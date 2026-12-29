import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { options } from "../../src/engine/engine";
import { createApp } from "../../src/server/app";
import { signIn } from "../../src/server/accounts";
import type { GameView, LogEntry, TableCommand } from "../../src/shared/games";

const env = rawEnv as unknown as PokerWiseEnv & { TEST_MIGRATIONS: D1Migration[] };
const ORIGIN = "https://pokerwise.test";
const app = createApp();

/** Invented players, keyed by letter. */
const people: Record<string, { id: string; cookie: string }> = {};
const bindings = { DB: env.DB, TABLES: env.TABLES, LEDGER: env.LEDGER };
beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  // Written directly, because these tests are about games. The ledger has its own.
  await env.DB.prepare(`INSERT INTO ledger_entries VALUES (1, 'semester_started', NULL, '{"seq":1,"at":0,"by":{"id":"x","name":"x"},"type":"semester_started","name":"Test term"}', 'x')`).run();
});
beforeEach(async () => {
  await env.DB.batch(["game_stats", "screens", "hands", "game_players", "games", "sessions", "users"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  for (const letter of "ABCDEF") {
    const token = await signIn(env.DB, { sub: letter, email: `${letter}@test.iitr.ac.in`, name: `Invented ${letter}` }, Date.now());
    const { id } = (await env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind(letter).first<{ id: string }>())!;
    people[letter] = { id, cookie: `__Host-session=${token}` };
  }
});

async function call(who: string, path: string, body?: unknown) {
  const response = await app.request(
    `${ORIGIN}/api${path}`,
    { method: body === undefined ? "GET" : "POST", headers: { cookie: people[who]?.cookie ?? "", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    bindings,
  );
  return { status: response.status, ...((await response.json()) as { game: GameView; error?: string; entries: LogEntry[]; members: unknown[] }) };
}
const id = (letter: string) => people[letter]!.id;
const body = (letters: string, extra = {}) => ({ mode: "real-cards-one-phone", players: [...letters].map(id), firstDealer: id(letters[0]!), buyIn: 500, blinds: { smallBlind: 10, bigBlind: 20, ante: 0 }, place: "", tournament: null, straddles: false, twice: false, voice: false, ...extra });
const start = async (who: string, letters: string) => (await call(who, "/games", body(letters))).game;
const send = (who: string, game: GameView, command: TableCommand, key: string = crypto.randomUUID()) =>
  call(who, `/games/${game.id}/commands`, { id: key, turn: game.turn, command });

describe("starting a game", () => {
  it("seats the players in order and returns names but no private details", async () => {
    const game = await start("A", "ABC");
    expect(game.state.seats.map((s) => s.id)).toEqual(["A", "B", "C"].map(id));
    expect(game.names[id("B")]).toEqual({ realName: "Invented B", nickname: null, avatar: 0 });
    const everything = JSON.stringify([game, await call("A", "/members")]);
    expect(everything).not.toContain("@");
    expect((await call("C", "/games/current")).game.id).toBe(game.id);
    expect((await call("D", "/games/current")).game).toBeNull();
  });

  it("lets nobody sit at two games, or run two", async () => {
    await start("A", "ABC");
    expect(await call("D", "/games", body("CDE"))).toMatchObject({ status: 409, error: "already_playing" });
    expect(await call("A", "/games", body("DEF"))).toMatchObject({ status: 409, error: "already_running" });
    expect((await start("D", "DEF")).state.seats).toHaveLength(3); // the refused tries left nothing behind
  });

  it("refuses bad requests", async () => {
    expect((await call("A", "/games", body("AB", { players: [id("A"), "nobody"] }))).error).toBe("unknown_player");
    for (const bad of [body("AB", { buyIn: 5.5 }), body("AB", { buyIn: "500" }), body("AB", { extra: 1 }), null]) {
      expect((await call("A", "/games", bad)).status).toBe(400);
    }
    expect((await call("A", "/games", body("A"))).error).toBe("need_two_players");
    expect((await call("A", "/games", body("AB", { buyIn: 10 }))).error).toBe("bad_amount");
    expect((await call("nobody", "/games", {})).status).toBe(401);
  });
});

describe("playing", () => {
  it("does nothing extra for a resend, and refuses an out-of-date screen", async () => {
    const game = await start("A", "ABC");
    const key = crypto.randomUUID();
    const first = await send("A", game, { type: "deal" }, key);
    const again = await send("A", game, { type: "deal" }, key);
    expect(again.game).toEqual({ ...first.game, now: expect.any(Number) });
    const late = await send("A", game, { type: "fold", player: id("A") });
    expect(late).toMatchObject({ status: 409, error: "stale", game: { turn: 1 } });
  });

  it("obeys two taps at once only once", async () => {
    let { game } = await send("A", await start("A", "ABC"), { type: "deal" });
    const both = await Promise.all([1, 2].map(() => send("A", game, { type: "call", player: id("A") })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    game = (await call("A", `/games/${game.id}`)).game;
    expect(game.state.seats[0]!.stack).toBe(480);
  });

  it("refuses moves the rules do not allow, and changes nothing", async () => {
    const { game } = await send("A", await start("A", "ABC"), { type: "deal" });
    for (const command of [{ type: "check", player: id("A") }, { type: "call", player: id("B") }, { type: "raise", player: id("A"), to: 30 }] as TableCommand[]) {
      expect((await send("A", game, command)).status).toBe(409);
    }
    for (const command of [{ type: "raise", player: id("A"), to: 40.5 }, { type: "setStack", player: id("A"), stack: 9 }]) {
      expect((await send("A", game, command as TableCommand)).status).toBe(400);
    }
    expect((await call("A", `/games/${game.id}`)).game).toEqual({ ...game, now: expect.any(Number) });
  });

  it("lets only the phone running the game act, and lets others only watch", async () => {
    const game = await start("A", "ABC");
    expect(await send("B", game, { type: "deal" })).toMatchObject({ status: 409, error: "not_operator" });
    expect((await send("D", game, { type: "deal" })).error).toBe("not_operator");
    expect((await call("D", `/games/${game.id}/takeover`, {})).error).toBe("not_seated");
    expect((await call("D", `/games/${game.id}`)).game.state.phase).toBe("between"); // watching is fine
    for (const path of [`/games/${game.id}`, `/games/${game.id}/log`]) expect((await call("nobody", path)).status).toBe(401);
  });

  it("moves to another seated player's phone, and says so in the log", async () => {
    const game = await start("A", "BC");
    expect((await call("B", `/games/${game.id}/takeover`, {})).game.operatorId).toBe(id("B"));
    expect((await send("B", game, { type: "deal" })).status).toBe(200);
    expect((await call("B", `/games/${game.id}/log`)).entries.flatMap((e) => e.events)).toContainEqual({ type: "takeover", player: id("B") });
  });

  it("undoes, and keeps both the action and the undo in the log", async () => {
    let { game } = await send("A", await start("A", "ABC"), { type: "deal" });
    const before = game.state;
    ({ game } = await send("A", game, { type: "raise", player: id("A"), to: 90 }));
    expect(game.undoSteps).toBe(2);
    ({ game } = await send("A", game, { type: "undo" }));
    expect(game.state).toEqual(before);
    const types = (await call("C", `/games/${game.id}/log`)).entries.map((e) => e.events[0]!.type);
    expect(types).toEqual(["undo", "raise", "dealt", "start"]);
  });

  it("adds a player to one game only, and never leaves half a seat behind", async () => {
    let game = await start("A", "ABC");
    const other = await start("D", "DE");
    expect((await send("A", game, { type: "join", player: id("D"), after: id("C") })).error).toBe("already_playing");
    expect((await send("A", game, { type: "join", player: id("F"), after: "nobody" })).error).toBe("unknown_player");
    ({ game } = await send("A", game, { type: "join", player: id("F"), after: id("A") }));
    expect(game.state.seats.map((s) => s.id)).toEqual(["A", "F", "B", "C"].map(id));
    expect((await send("D", other, { type: "join", player: id("F"), after: id("E") })).error).toBe("already_playing");
  });

  it("saves the final counts and frees everyone to play again", async () => {
    let { game } = await send("A", await start("A", "ABC"), { type: "deal" });
    while (game.state.phase === "betting") ({ game } = await send("A", game, { type: "fold", player: options(game.state)!.player }));
    ({ game } = await send("A", game, { type: "end" }));
    const row = await env.DB.prepare("SELECT result, ended_at FROM games").first<{ result: string; ended_at: number }>();
    expect(JSON.parse(row!.result)).toEqual({ hands: 1, buyIn: 500, tournament: false, players: [{ id: id("A"), boughtIn: 500, stack: 500 }, { id: id("B"), boughtIn: 500, stack: 490 }, { id: id("C"), boughtIn: 500, stack: 510 }] });
    expect((await call("A", "/games/current")).game).toBeNull();
    expect((await call("B", `/games/${game.id}`)).game.state.phase).toBe("ended");
    expect((await send("A", game, { type: "deal" })).status).toBe(409);
    await start("B", "BC");
  });

  it("saves the result on the next look if that failed the first time", async () => {
    const { game } = await send("A", await start("A", "AB"), { type: "end" });
    await env.DB.batch([env.DB.prepare("UPDATE games SET ended_at = NULL, result = NULL"), env.DB.prepare("UPDATE game_players SET active = 1")]);
    expect((await call("A", "/games/current")).game).toBeNull();
    expect((await env.DB.prepare("SELECT result FROM games WHERE id = ?").bind(game.id).first<{ result: string }>())!.result).toContain("boughtIn");
  });
});
