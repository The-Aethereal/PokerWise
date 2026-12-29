import { PLACE_MAX } from "../shared/config";
import { cleanText } from "../shared/nickname";
import type { Me } from "../shared/api";
import type { CommandBody, GameProblem, GameView, LogEntry, Member, NewGameBody, PlayerName, TableMode, TableView } from "../shared/games";
import { theLedger } from "./ledger";

interface GameRow {
  id: string;
  mode: TableMode;
  operator_id: string;
  ended_at: number | null;
  created_at: number;
  place: string | null;
}

type Outcome = { ok: true; game: GameView } | { ok: false; problem: GameProblem; game?: GameView };

const tableFor = (env: PokerWiseEnv, id: string) => env.TABLES.get(env.TABLES.idFromName(id));
const nameOf = (me: Me): PlayerName => ({ realName: me.realName, nickname: me.nickname, avatar: me.avatar });

const GAME = "SELECT id, mode, operator_id, ended_at, created_at, place FROM games g";
// No 0, O, 1 or I, which look alike when read out across a room.
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE = /^[A-HJ-NP-Z2-9]{6}$/;

export async function listMembers(db: D1Database): Promise<Member[]> {
  const { results } = await db
    .prepare(
      `SELECT id, real_name, nickname, avatar, EXISTS (SELECT 1 FROM game_players p WHERE p.user_id = u.id AND p.active = 1) AS playing
       FROM users u ORDER BY real_name COLLATE NOCASE, id`,
    )
    .all<{ id: string; real_name: string; nickname: string | null; avatar: number; playing: number }>();
  return results.map((r) => ({ id: r.id, realName: r.real_name, nickname: r.nickname, avatar: r.avatar, playing: r.playing === 1 }));
}

/** The game this player is seated at or running, if any. */
export async function currentGame(env: PokerWiseEnv, me: Me): Promise<GameView | null> {
  const row = await env.DB.prepare(
    `${GAME} WHERE ended_at IS NULL AND (operator_id = ?1 OR EXISTS (SELECT 1 FROM game_players p WHERE p.game_id = g.id AND p.user_id = ?1 AND p.active = 1)) ORDER BY created_at DESC`,
  )
    .bind(me.id)
    .first<GameRow>();
  if (!row) return null;
  const game = await openGame(env, row, me.id);
  return game.state.phase === "ended" ? null : game;
}

/** Any signed-in student with the link may watch. The id cannot be guessed. */
export async function readGame(env: PokerWiseEnv, me: Me, id: string): Promise<GameView | null> {
  const row = await gameRow(env.DB, id);
  return row && openGame(env, row, me.id);
}

/** While a game runs, whoever watches it may read its log. Afterwards it is for the people who played. */
export async function readLog(env: PokerWiseEnv, me: Me, id: string): Promise<LogEntry[] | null> {
  const row = await gameRow(env.DB, id);
  if (!row || (row.ended_at && row.operator_id !== me.id && !(await playedIn(env.DB, me, id)))) return null;
  return tableFor(env, id).log();
}

export const playedIn = async (db: D1Database, me: Me, id: string) => (await db.prepare("SELECT 1 FROM game_players WHERE game_id = ? AND user_id = ?").bind(id, me.id).first()) !== null;

export async function findByCode(db: D1Database, code: string): Promise<string | null> {
  const row = await db.prepare("SELECT id FROM games WHERE code = ? AND ended_at IS NULL").bind(code).first<{ id: string }>();
  return row?.id ?? null;
}

/** Hands a phone's live connection to the table. */
export async function connect(env: PokerWiseEnv, me: Me, id: string, request: Request): Promise<Response | null> {
  if (!(await gameRow(env.DB, id))) return null;
  // A new request, so nothing the browser sent can pass for these headers.
  const headers = { upgrade: "websocket", "x-player": me.id, "x-name": encodeURIComponent(JSON.stringify(nameOf(me))) };
  return tableFor(env, id).fetch(new Request(request.url, { headers }));
}

export async function startGame(env: PokerWiseEnv, me: Me, body: NewGameBody): Promise<Outcome> {
  const own = body.mode !== "real-cards-one-phone"; // everyone joins from their own device
  if (own ? body.players.length !== 1 || body.players[0] !== me.id : body.players.length < 2) return { ok: false, problem: "need_two_players" };
  const { results: users } = await env.DB.prepare(`SELECT id, real_name, nickname, avatar FROM users WHERE id IN (${body.players.map(() => "?").join()})`)
    .bind(...body.players)
    .all<{ id: string; real_name: string; nickname: string | null; avatar: number }>();
  if (users.length !== new Set(body.players).size) return { ok: false, problem: "unknown_player" };
  const names = Object.fromEntries(users.map((u) => [u.id, { realName: u.real_name, nickname: u.nickname, avatar: u.avatar }]));

  const place = cleanText(body.place, PLACE_MAX);
  if (!place.ok) return { ok: false, problem: "bad_text" };

  const id = crypto.randomUUID();
  const now = Date.now();
  const code = own ? newCode() : null;
  const table = tableFor(env, id);
  const { mode, players, firstDealer, buyIn, blinds, tournament, straddles, twice, voice } = body;
  const started = await table.start({ mode, code, names, players, firstDealer, buyIn, blinds, straddles, asksTwice: twice, voice, minutes: tournament?.minutes ?? 0, tournament: tournament && { rebuys: tournament.rebuys } }, me.id);
  if (!started.ok) return started;
  try {
    await env.DB.batch([
      // Every game belongs to a semester. Without an open one no game row is written, and the seats below then fail.
      env.DB.prepare(
        `INSERT INTO games (id, mode, operator_id, created_at, place, code) SELECT ?, ?, ?, ?, ?, ?
         WHERE (SELECT type FROM ledger_entries WHERE type IN ('semester_started', 'semester_closed') ORDER BY seq DESC LIMIT 1) = 'semester_started'`,
      ).bind(id, mode, me.id, now, place.value || null, code),
      ...players.map((p) => env.DB.prepare("INSERT INTO game_players (game_id, user_id) VALUES (?, ?)").bind(id, p)),
    ]);
  } catch (error) {
    await table.discard();
    return { ok: false, problem: takenBy(error) };
  }
  return { ok: true, game: await openGame(env, { id, mode, operator_id: me.id, ended_at: null, created_at: now, place: place.value || null }, me.id) };
}

export async function sendCommand(env: PokerWiseEnv, me: Me, id: string, body: CommandBody): Promise<Outcome | null> {
  const row = await gameRow(env.DB, id);
  if (!row) return null;
  const { command } = body;
  const joining = command.type === "join" && !row.ended_at && (command.player === me.id || row.operator_id === me.id) ? command.player : null;
  let name = nameOf(me);
  if (joining) {
    const user = await env.DB.prepare("SELECT real_name, nickname, avatar FROM users WHERE id = ?").bind(joining).first<{ real_name: string; nickname: string | null; avatar: number }>();
    if (!user) return { ok: false, problem: "unknown_player" };
    name = { realName: user.real_name, nickname: user.nickname, avatar: user.avatar };
    try {
      // Take the seat first, so two games cannot both add the same person.
      await env.DB.prepare("INSERT INTO game_players (game_id, user_id) VALUES (?, ?) ON CONFLICT (game_id, user_id) DO NOTHING").bind(id, joining).run();
    } catch (error) {
      return { ok: false, problem: takenBy(error), game: await openGame(env, row, me.id) };
    }
  }
  const result = await tableFor(env, id).command(body, me.id, name);
  const isAt = (player: string) => result.view.state.seats.some((s) => s.id === player);
  // A refused newcomer, or someone who gave the seat up before the first hand, is free again. Only the
  // command that concerns them may do this: any other could arrive while they are just sitting down.
  const leaver = joining ?? (command.type === "leave" ? command.player : null);
  if (leaver && !isAt(leaver)) await env.DB.prepare("DELETE FROM game_players WHERE game_id = ? AND user_id = ?").bind(id, leaver).run();
  if (command.type === "ballot" && result.removed && !isAt(result.removed)) await env.DB.prepare("DELETE FROM game_players WHERE game_id = ? AND user_id = ?").bind(id, result.removed).run();
  const game = await present(env, row, result.view);
  return result.ok ? { ok: true, game } : { ok: false, problem: result.problem, game };
}

/**
 * With one phone, any seated player can move the game to their own, for example when the first one's battery dies.
 * It is logged under their name. With own phones, the table picks a new host by itself.
 */
export async function takeOver(env: PokerWiseEnv, me: Me, id: string): Promise<Outcome | null> {
  const row = await gameRow(env.DB, id);
  if (!row) return null;
  const table = tableFor(env, id);
  const { state } = await table.view(null);
  if (row.ended_at || row.mode !== "real-cards-one-phone") return { ok: false, problem: "not_now" };
  if (!state.seats.some((s) => s.id === me.id && !s.left)) return { ok: false, problem: "not_seated" };
  if (row.operator_id !== me.id) {
    try {
      await env.DB.prepare("UPDATE games SET operator_id = ? WHERE id = ? AND ended_at IS NULL").bind(me.id, id).run();
    } catch (error) {
      return { ok: false, problem: takenBy(error) };
    }
    await table.setHost(me.id, "takeover");
  }
  return { ok: true, game: await openGame(env, { ...row, operator_id: me.id }, me.id) };
}

const gameRow = (db: D1Database, id: string) => db.prepare(`${GAME} WHERE id = ?`).bind(id).first<GameRow>();

async function openGame(env: PokerWiseEnv, row: GameRow, viewer: string | null): Promise<GameView> {
  return present(env, row, await tableFor(env, row.id).view(viewer));
}

async function present(env: PokerWiseEnv, row: GameRow, view: TableView): Promise<GameView> {
  // The table is what counts. Whatever could not be saved elsewhere earlier is saved at the next look.
  if (!row.ended_at) {
    if (view.state.phase === "ended") await saveResult(env, row, view);
    else if (view.state.seats.some((s) => s.left)) await freeLeavers(env.DB, row.id, view);
  }
  const { results } = await env.DB
    .prepare("SELECT id, real_name, nickname, avatar FROM users WHERE id = ?2 OR id IN (SELECT user_id FROM game_players WHERE game_id = ?1)")
    .bind(row.id, view.operatorId || row.operator_id)
    .all<{ id: string; real_name: string; nickname: string | null; avatar: number }>();
  const names = Object.fromEntries(results.map((r) => [r.id, { realName: r.real_name, nickname: r.nickname, avatar: r.avatar }]));
  return { ...view, id: row.id, operatorId: view.operatorId || row.operator_id, names: { ...view.names, ...names } };
}

/** People who left for good may sit down somewhere else. */
async function freeLeavers(db: D1Database, id: string, { state }: TableView): Promise<void> {
  const left = state.seats.filter((s) => s.left).map((s) => s.id);
  await db.prepare(`UPDATE game_players SET active = 0 WHERE game_id = ? AND active = 1 AND user_id IN (${left.map(() => "?").join()})`).bind(id, ...left).run();
}

async function saveResult(env: PokerWiseEnv, row: GameRow, { state, operatorId }: TableView): Promise<void> {
  // The ledger comes first. Doing it twice is harmless, and the game counts as unfinished until the entry exists.
  // If that fails, for example because no semester is open, the next look at the game tries again.
  // A game without a single hand has no result to record.
  if (state.handNumber > 0) {
    const recorded = await theLedger(env).recordGame({
      game: row.id,
      mode: row.mode,
      startedAt: row.created_at,
      place: row.place,
      hands: state.handNumber,
      ...(state.tournament ? { tournament: true as const } : {}),
      host: operatorId || row.operator_id,
      players: state.seats.map(({ id, boughtIn, stack }) => ({ id, boughtIn, stack })),
    });
    if (!recorded.ok) {
      console.warn(JSON.stringify({ event: "result_waiting", game: row.id, problem: recorded.problem }));
      return;
    }
  }
  const result = { hands: state.handNumber, buyIn: state.buyIn, tournament: state.tournament !== null, players: state.seats.map(({ id, boughtIn, stack }) => ({ id, boughtIn, stack })) };
  await env.DB.batch([
    env.DB.prepare("UPDATE games SET ended_at = ?, result = ? WHERE id = ? AND ended_at IS NULL").bind(Date.now(), JSON.stringify(result), row.id),
    env.DB.prepare("UPDATE game_players SET active = 0 WHERE game_id = ?").bind(row.id),
    ...Object.entries(await tableFor(env, row.id).tallies()).map(([player, tally]) => env.DB.prepare("INSERT OR REPLACE INTO game_stats (game_id, user_id, body) VALUES (?, ?, ?)").bind(row.id, player, JSON.stringify(tally))),
  ]);
}

function newCode(): string {
  // 32 letters, so every value of 5 random bits is one of them and none is favoured.
  return [...crypto.getRandomValues(new Uint8Array(6))].map((b) => CODE_LETTERS[b & 31]).join("");
}

/** Turns a broken "only one at a time" rule into something to tell the player. Anything else is a real fault. */
function takenBy(error: unknown): GameProblem {
  const message = (error as Error).message;
  if (message.includes("UNIQUE") && message.includes("games.operator_id")) return "already_running";
  if (message.includes("UNIQUE") && message.includes("game_players.user_id")) return "already_playing";
  if (message.includes("FOREIGN KEY")) return "no_semester";
  throw error;
}

const SCREEN_DAYS = 2;
export const SCREEN_TOKEN = /^[A-Za-z0-9_-]{22}$/;

/** A player at the table lets a laptop or TV show it. */
export async function linkScreen(env: PokerWiseEnv, me: Me, token: string): Promise<string | null> {
  const game = await currentGame(env, me);
  if (!game) return null;
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM screens WHERE linked_at < ?").bind(now - SCREEN_DAYS * 24 * 60 * 60 * 1000),
    env.DB.prepare("INSERT OR REPLACE INTO screens (token, game_id, linked_at) VALUES (?, ?, ?)").bind(token, game.id, now),
  ]);
  return game.id;
}

async function screenGame(db: D1Database, token: string): Promise<GameRow | null> {
  const row = await db.prepare("SELECT game_id FROM screens WHERE token = ?").bind(token).first<{ game_id: string }>();
  return row && gameRow(db, row.game_id);
}

/** Needs no sign-in: the token came from this very screen, and it opens only what everyone at the table sees. */
export async function readScreen(env: PokerWiseEnv, token: string): Promise<GameView | null> {
  const row = await screenGame(env.DB, token);
  return row && openGame(env, row, null);
}

export async function connectScreen(env: PokerWiseEnv, token: string, request: Request): Promise<Response | null> {
  const row = await screenGame(env.DB, token);
  return row && tableFor(env, row.id).fetch(new Request(request.url, { headers: { upgrade: "websocket" } }));
}
