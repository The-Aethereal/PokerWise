import { PLACE_MAX } from "../shared/config";
import { cleanText } from "../shared/nickname";
import type { Me } from "../shared/api";
import { theLedger } from "./ledger";
import type { CommandBody, GameProblem, GameView, LogEntry, Member, NewGameBody, TableView } from "../shared/games";

interface GameRow {
  id: string;
  operator_id: string;
  ended_at: number | null;
  created_at: number;
  place: string | null;
}

type Outcome = { ok: true; game: GameView } | { ok: false; problem: GameProblem; game?: GameView };

const tableFor = (env: PokerWiseEnv, id: string) => env.TABLES.get(env.TABLES.idFromName(id));

const MINE = `SELECT id, operator_id, ended_at, created_at, place FROM games g
  WHERE (operator_id = ?1 OR EXISTS (SELECT 1 FROM game_players p WHERE p.game_id = g.id AND p.user_id = ?1))`;

export async function listMembers(db: D1Database): Promise<Member[]> {
  const { results } = await db
    .prepare(
      `SELECT id, real_name, nickname, EXISTS (SELECT 1 FROM game_players p WHERE p.user_id = u.id AND p.active = 1) AS playing
       FROM users u ORDER BY real_name COLLATE NOCASE, id`,
    )
    .all<{ id: string; real_name: string; nickname: string | null; playing: number }>();
  return results.map((r) => ({ id: r.id, realName: r.real_name, nickname: r.nickname, playing: r.playing === 1 }));
}

/** The game this player is seated at or running, if any. */
export async function currentGame(env: PokerWiseEnv, me: Me): Promise<GameView | null> {
  const row = await env.DB.prepare(`${MINE} AND ended_at IS NULL ORDER BY created_at DESC`).bind(me.id).first<GameRow>();
  if (!row) return null;
  const game = await openGame(env, row);
  return game.state.phase === "ended" ? null : game;
}

/** Null when there is no such game, or this player has no part in it. */
export async function readGame(env: PokerWiseEnv, me: Me, id: string): Promise<GameView | null> {
  const row = await myGame(env.DB, me, id);
  return row && openGame(env, row);
}

export async function readLog(env: PokerWiseEnv, me: Me, id: string): Promise<LogEntry[] | null> {
  return (await myGame(env.DB, me, id)) && tableFor(env, id).log();
}

export async function startGame(env: PokerWiseEnv, me: Me, body: NewGameBody): Promise<Outcome> {
  const known = await env.DB.prepare(`SELECT count(*) AS n FROM users WHERE id IN (${body.players.map(() => "?").join()})`).bind(...body.players).first<{ n: number }>();
  if (known!.n !== new Set(body.players).size) return { ok: false, problem: "unknown_player" };

  const place = cleanText(body.place, PLACE_MAX);
  if (!place.ok) return { ok: false, problem: "bad_text" };

  const id = crypto.randomUUID();
  const now = Date.now();
  const table = tableFor(env, id);
  const started = await table.start({ players: body.players, firstDealer: body.firstDealer, buyIn: body.buyIn, blinds: body.blinds }, me.id);
  if (!started.ok) return started;
  try {
    await env.DB.batch([
      // Every game belongs to a semester. Without an open one no game row is written, and the seats below then fail.
      env.DB.prepare(
        `INSERT INTO games (id, mode, operator_id, created_at, place) SELECT ?, 'real-cards-one-phone', ?, ?, ?
         WHERE (SELECT type FROM ledger_entries WHERE type IN ('semester_started', 'semester_closed') ORDER BY seq DESC LIMIT 1) = 'semester_started'`,
      ).bind(id, me.id, now, place.value || null),
      ...body.players.map((p) => env.DB.prepare("INSERT INTO game_players (game_id, user_id) VALUES (?, ?)").bind(id, p)),
    ]);
  } catch (error) {
    await table.discard();
    return { ok: false, problem: takenBy(error) };
  }
  return { ok: true, game: await openGame(env, { id, operator_id: me.id, ended_at: null, created_at: now, place: place.value || null }) };
}

export async function sendCommand(env: PokerWiseEnv, me: Me, id: string, body: CommandBody): Promise<Outcome | null> {
  const row = await myGame(env.DB, me, id);
  if (!row) return null;
  if (row.operator_id !== me.id) return { ok: false, problem: "not_operator", game: await openGame(env, row) };

  const joining = body.command.type === "join" ? body.command.player : null;
  if (joining && !row.ended_at) {
    const known = await env.DB.prepare("SELECT 1 FROM users WHERE id = ?").bind(joining).first();
    if (!known) return { ok: false, problem: "unknown_player" };
    try {
      // Take the seat first, so two games cannot both add the same person.
      await env.DB.prepare("INSERT INTO game_players (game_id, user_id) VALUES (?, ?) ON CONFLICT (game_id, user_id) DO NOTHING").bind(id, joining).run();
    } catch (error) {
      return { ok: false, problem: takenBy(error), game: await openGame(env, row) };
    }
  }
  const result = await tableFor(env, id).command(body, me.id);
  if (joining && !result.view.state.seats.some((s) => s.id === joining)) {
    await env.DB.prepare("DELETE FROM game_players WHERE game_id = ? AND user_id = ?").bind(id, joining).run();
  }
  const game = await present(env, row, result.view);
  return result.ok ? { ok: true, game } : { ok: false, problem: result.problem, game };
}

/**
 * Any seated player can move the game to their own phone, for example when the first one's battery dies.
 * It is logged under their name.
 */
export async function takeOver(env: PokerWiseEnv, me: Me, id: string): Promise<Outcome | null> {
  const row = await myGame(env.DB, me, id);
  if (!row) return null;
  if (row.ended_at) return { ok: false, problem: "not_now" };
  if (row.operator_id !== me.id) {
    try {
      await env.DB.prepare("UPDATE games SET operator_id = ? WHERE id = ? AND ended_at IS NULL").bind(me.id, id).run();
    } catch (error) {
      return { ok: false, problem: takenBy(error) };
    }
    await tableFor(env, id).note({ type: "takeover", player: me.id }, me.id);
  }
  return { ok: true, game: await openGame(env, { ...row, operator_id: me.id }) };
}

async function myGame(db: D1Database, me: Me, id: string): Promise<GameRow | null> {
  return db.prepare(`${MINE} AND id = ?2`).bind(me.id, id).first<GameRow>();
}

async function openGame(env: PokerWiseEnv, row: GameRow): Promise<GameView> {
  return present(env, row, await tableFor(env, row.id).view());
}

async function present(env: PokerWiseEnv, row: GameRow, view: TableView): Promise<GameView> {
  // The table is what counts. If saving the result failed earlier, the next look at the game saves it.
  if (view.state.phase === "ended" && !row.ended_at) await saveResult(env, row, view);
  const { results } = await env.DB
    .prepare("SELECT id, real_name, nickname FROM users WHERE id = ?2 OR id IN (SELECT user_id FROM game_players WHERE game_id = ?1)")
    .bind(row.id, row.operator_id)
    .all<{ id: string; real_name: string; nickname: string | null }>();
  const names = Object.fromEntries(results.map((r) => [r.id, { realName: r.real_name, nickname: r.nickname }]));
  return { ...view, id: row.id, operatorId: row.operator_id, names };
}

async function saveResult(env: PokerWiseEnv, row: GameRow, { state }: TableView): Promise<void> {
  // The ledger comes first. Doing it twice is harmless, and the game counts as unfinished until the entry exists.
  // If that fails, for example because no semester is open, the next look at the game tries again.
  const recorded = await theLedger(env).recordGame({
    game: row.id,
    startedAt: row.created_at,
    place: row.place,
    hands: state.handNumber,
    host: row.operator_id,
    players: state.seats.map(({ id, boughtIn, stack }) => ({ id, boughtIn, stack })),
  });
  if (!recorded.ok) {
    console.warn(JSON.stringify({ event: "result_waiting", game: row.id, problem: recorded.problem }));
    return;
  }
  const result = { hands: state.handNumber, players: state.seats.map(({ id, boughtIn, stack }) => ({ id, boughtIn, stack })) };
  await env.DB.batch([
    env.DB.prepare("UPDATE games SET ended_at = ?, result = ? WHERE id = ? AND ended_at IS NULL").bind(Date.now(), JSON.stringify(result), row.id),
    env.DB.prepare("UPDATE game_players SET active = 0 WHERE game_id = ?").bind(row.id),
  ]);
}

/** Turns a broken "only one at a time" rule into something to tell the player. Anything else is a real fault. */
function takenBy(error: unknown): GameProblem {
  const message = (error as Error).message;
  if (message.includes("UNIQUE") && message.includes("games.operator_id")) return "already_running";
  if (message.includes("UNIQUE") && message.includes("game_players.user_id")) return "already_playing";
  if (message.includes("FOREIGN KEY")) return "no_semester";
  throw error;
}
