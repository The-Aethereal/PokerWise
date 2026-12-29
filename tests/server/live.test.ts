import { applyD1Migrations, runDurableObjectAlarm, runInDurableObject, type D1Migration } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app";
import { signIn } from "../../src/server/accounts";
import { WAIT } from "../../src/shared/config";
import type { ChatMessage, GameView, LiveMessage, LogEntry, TableCommand, TableView, VoiceMember } from "../../src/shared/games";

const env = rawEnv as unknown as PokerWiseEnv & { TEST_MIGRATIONS: D1Migration[] };
const ORIGIN = "https://pokerwise.test";
const app = createApp();
const bindings = { DB: env.DB, TABLES: env.TABLES, LEDGER: env.LEDGER };
const cookies: Record<string, string> = {};

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.prepare(`INSERT INTO ledger_entries VALUES (1, 'semester_started', NULL, '{"seq":1,"at":0,"by":{"id":"x","name":"x"},"type":"semester_started","name":"Test term"}', 'x')`).run();
});
beforeEach(async () => {
  await env.DB.batch(["game_stats", "screens", "hands", "game_players", "games", "sessions", "users"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  for (const id of "ABCDEFG") cookies[id] = `__Host-session=${await signIn(env.DB, { id, sub: id, email: `${id}@test.iitr.ac.in`, name: `Invented ${id}` }, Date.now())}`;
});

async function call(who: string, path: string, body?: unknown) {
  const init = { method: body === undefined ? "GET" : "POST", headers: { cookie: cookies[who] ?? "", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await app.request(`${ORIGIN}/api${path}`, init, bindings);
  return { status: response.status, ...((await response.json()) as { game: GameView; id: string; error?: string; entries: LogEntry[] }) };
}

/** One phone at the table: what it was last shown, and everything it received. */
class Phone {
  game: TableView = undefined!;
  chat: ChatMessage[] = [];
  nudges: string[] = [];
  received: string[] = [];
  #socket!: WebSocket;
  constructor(readonly who: string, readonly id: string) {}
  async open(origin = ORIGIN) {
    const response = await app.request(`${ORIGIN}/api/games/${this.id}/live`, { headers: { cookie: cookies[this.who]!, origin, upgrade: "websocket" } }, bindings);
    if (response.status !== 101) return response.status;
    this.#socket = response.webSocket!;
    this.game = undefined!;
    this.#socket.addEventListener("message", ({ data }) => {
      this.received.push(data as string);
      const message = JSON.parse(data as string) as LiveMessage;
      if (message.type === "game") this.game = message.game;
      if (message.type === "chat") this.chat.push(...message.messages);
      if (message.type === "nudge") this.nudges.push(message.by);
    });
    this.#socket.accept();
    await settled(() => this.game !== undefined);
    return 101;
  }
  say(message: unknown) {
    this.#socket.send(JSON.stringify(message));
  }
  heard = () => this.received.map((m) => JSON.parse(m) as LiveMessage);
  /** Who this phone was last told is in voice chat. */
  talking = () => (this.heard().findLast((m) => m.type === "voice") as { members: VoiceMember[] } | undefined)?.members.map((m) => m.id).sort().join("") ?? "";
  close() {
    this.#socket.close(1000, "bye");
  }
}
async function settled(done: () => boolean) {
  for (let i = 0; i < 2000 && !done(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(done()).toBe(true);
}

let id = "";
let phones: Record<string, Phone> = {};
const table = () => env.TABLES.get(env.TABLES.idFromName(id));
const now = async () => (await call("A", `/games/${id}`)).game;
async function send(who: string, command: TableCommand, turn?: number, key: string = crypto.randomUUID()) {
  return call(who, `/games/${id}/commands`, { id: key, turn: turn ?? (await now()).turn, command });
}
const ok = async (who: string, command: TableCommand) => {
  const result = await send(who, command);
  expect(result.error, `${who} ${command.type}`).toBeUndefined();
  return result.game;
};
/** Moves the table's clock on by making everything it remembers older. */
const later = (ms: number) =>
  runInDurableObject(table(), (_: unknown, ctx: DurableObjectState) => {
    const saved = ctx.storage.kv.get<{ gone: Record<string, number>; turnSince: number; vote: { endsAt: number } | null }>("game")!;
    saved.turnSince -= ms;
    for (const p of Object.keys(saved.gone)) saved.gone[p]! -= ms;
    if (saved.vote) saved.vote.endsAt -= ms;
    ctx.storage.kv.put("game", saved);
  });
const events = async () => (await call("A", `/games/${id}/log`)).entries.flatMap((e) => e.events);

async function open(letters: string, online = false) {
  phones = {};
  const body = { mode: online ? "online" : "real-cards-own-phones", players: [letters[0]], firstDealer: letters[0], buyIn: 500, blinds: { smallBlind: 10, bigBlind: 20, ante: 0 }, place: "", tournament: null, straddles: false, twice: false, voice: online };
  ({ id } = (await call(letters[0]!, "/games", body)).game);
  for (const [i, who] of [...letters].entries()) {
    phones[who] = new Phone(who, id);
    await phones[who].open();
    if (i > 0) await ok(who, { type: "join", player: who, after: letters[i - 1]! });
  }
}
const drop = async (who: string) => {
  phones[who]!.close();
  for (let i = 0; i < 1000 && (await now()).gone[who] === undefined; i++) await new Promise((r) => setTimeout(r, 5));
  expect((await now()).gone[who]).toBeDefined();
};
afterEach(() => Object.values(phones).forEach((p) => p.close()));

describe("joining", () => {
  it("lets people sit down with the code, and watch without sitting", async () => {
    await open("AB");
    const { code } = await now();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect((await call("C", `/join/${code!.toLowerCase()}`)).id).toBe(id);
    expect((await call("C", "/join/AAAAAA")).status).toBe(404);
    const watcher = new Phone("C", id);
    await watcher.open();
    for (const command of [{ type: "chat", text: "hi" }, { type: "deal" }, { type: "startVote", kind: "kick", player: "B" }] as TableCommand[]) {
      expect((await send("C", command)).error).toBe("not_seated");
    }
    await ok("C", { type: "join", player: "C", after: "A" });
    await settled(() => watcher.game.state.seats.length === 3);
    expect(watcher.game.state.seats.map((s) => s.id).join("")).toBe("ACB");
    expect(watcher.game.names.C!.realName).toBe("Invented C");
    watcher.close();
  });

  it("lets nobody seat someone else, or sit twice", async () => {
    await open("AB");
    expect((await send("A", { type: "join", player: "C", after: "A" })).error).toBe("not_host");
    expect((await call("C", "/games/current")).game).toBeNull(); // C kept no half seat
    expect((await send("B", { type: "join", player: "B", after: "A" })).error).toBe("already_seated");
    expect((await call("B", "/games", { mode: "real-cards-own-phones", players: ["B"], firstDealer: "B", buyIn: 500, blinds: { smallBlind: 1, bigBlind: 2, ante: 0 }, place: "", tournament: null, straddles: false, twice: false, voice: false })).error).toBe("already_playing");
  });

  it("refuses live connections from other sites and from people not signed in", async () => {
    await open("AB");
    expect(await new Phone("C", id).open("https://evil.example")).toBe(403);
    cookies.X = "";
    expect(await new Phone("X", id).open()).toBe(401);
  });

  it("frees the seat of someone who leaves before the first hand, and closes an empty table", async () => {
    await open("AB");
    await ok("B", { type: "leave", player: "B" });
    expect((await call("B", "/games/current")).game).toBeNull();
    await ok("A", { type: "leave", player: "A" });
    expect(await env.DB.prepare("SELECT ended_at IS NOT NULL AS ended FROM games").first()).toEqual({ ended: 1 });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM ledger_entries").first()).toEqual({ n: 1 }); // nothing to record
  });
});

describe("playing", () => {
  it("lets each player act only for themselves, and shows everyone the result", async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    expect((await send("B", { type: "fold", player: "A" })).error).toBe("not_your_turn");
    expect((await send("B", { type: "call", player: "B" })).error).toBe("not_your_turn");
    expect((await send("B", { type: "undo" })).error).toBe("not_host");
    expect((await send("B", { type: "award", pot: 0, winners: ["B"] })).error).toBe("not_now");
    await ok("A", { type: "raise", player: "A", to: 60 });
    await settled(() => Object.values(phones).every((p) => p.game.state.hand?.currentBet === 60));
  });

  it("does not mind other things happening between seeing the table and tapping", async () => {
    await open("ABC");
    const { turn } = await ok("A", { type: "deal" });
    await ok("C", { type: "chat", text: "good luck" });
    await ok("C", { type: "rebuy", player: "C", amount: 100 });
    expect((await send("A", { type: "call", player: "A" }, turn)).status).toBe(200);
    expect((await send("A", { type: "call", player: "A" }, turn)).error).toBe("stale");
  });

  const toShowdown = async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    for (const who of ["A", "B"]) await ok(who, { type: "call", player: who });
    await ok("C", { type: "check", player: "C" });
    for (let street = 0; street < 3; street++) for (const who of ["B", "C", "A"]) await ok(who, { type: "check", player: who });
  };

  it("awards the pot when everyone in the hand names the same winner", async () => {
    await toShowdown();
    await ok("A", { type: "claim", pot: 0, winners: ["B"] });
    await ok("B", { type: "claim", pot: 0, winners: ["B"] });
    const waiting = await now();
    expect([waiting.state.phase, waiting.chosen]).toEqual(["showdown", ["A", "B"]]);
    expect(JSON.stringify(waiting)).not.toContain('"claims"'); // answers stay private until everyone has given one
    const after = await ok("C", { type: "claim", pot: 0, winners: ["B"] });
    expect(after.state.seats.map((s) => s.stack)).toEqual([480, 540, 480]);
  });

  it("asks everyone again when the answers differ, and accepts a chop", async () => {
    await toShowdown();
    const claim = (who: string, ...winners: string[]) => ok(who, { type: "claim", pot: 0, winners });
    await claim("A", "A");
    await claim("B", "B");
    expect(await claim("C", "B")).toMatchObject({ disagreed: true, chosen: [], state: { phase: "showdown" } });
    await claim("A", "A", "B");
    await claim("B", "B", "A"); // the order does not matter
    expect((await claim("C", "A", "B")).state.seats.map((s) => s.stack)).toEqual([510, 510, 480]);
  });

  it("stops play while paused", async () => {
    await open("AB");
    await ok("A", { type: "deal" });
    expect((await send("B", { type: "pause", on: true })).error).toBe("not_host");
    await ok("A", { type: "pause", on: true });
    expect((await send("A", { type: "fold", player: "A" })).error).toBe("paused");
    await ok("A", { type: "pause", on: false });
    await ok("A", { type: "fold", player: "A" });
  });

  it("records the result under the right mode", async () => {
    await open("AB");
    await ok("A", { type: "deal" });
    await ok("A", { type: "fold", player: "A" });
    await ok("A", { type: "end" });
    const row = await env.DB.prepare("SELECT body FROM ledger_entries WHERE ref = ?").bind(id).first<{ body: string }>();
    expect(JSON.parse(row!.body)).toMatchObject({ mode: "real-cards-own-phones", host: { id: "A" }, players: [{ id: "A", stack: 490 }, { id: "B", stack: 510 }] });
  });
});

describe("dropping out", () => {
  const absent = (player: string): TableCommand => ({ type: "startVote", kind: "absent", player });

  it("gives the exact state back on reconnecting", async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    await drop("C");
    await ok("A", { type: "raise", player: "A", to: 80 });
    await phones.C!.open();
    await settled(() => phones.C!.game.gone.C === undefined);
    expect(phones.C!.game.state).toEqual((await now()).state);
  });

  it("allows a vote after 20 seconds, then folds or checks for them until they return", async () => {
    await open("ABCD");
    await ok("A", { type: "deal" }); // D acts first
    await drop("D");
    expect((await send("A", absent("D"))).error).toBe("too_soon");
    expect((await send("A", absent("B"))).error).toBe("not_now");
    await later(WAIT.gone);
    const { vote } = await ok("A", absent("D"));
    expect(vote).toMatchObject({ voters: ["A", "B", "C"], yes: ["A"] });
    const after = await ok("B", { type: "ballot", vote: vote!.id, yes: true });
    expect([after.vote, after.state.hand!.toAct, after.state.seats[3]!.folded]).toEqual([null, "A", true]);
    expect(await events()).toContainEqual({ type: "vote", kind: "absent", player: "D", passed: true, yes: 2, voters: 3 });
    await phones.D!.open();
    expect((await ok("D", { type: "back", player: "D" })).state.seats[3]).toMatchObject({ away: false, sittingOut: false });
  });

  it("waits 30 seconds with only two players in the hand", async () => {
    await open("AB");
    await ok("A", { type: "deal" });
    await drop("A");
    await later(WAIT.gone + 1000);
    expect((await send("B", absent("A"))).error).toBe("too_soon");
    await later(WAIT.goneHeadsUp - WAIT.gone);
    expect((await ok("B", absent("A"))).state.phase).toBe("between"); // one voter, one yes
  });

  it("cancels the vote when they reconnect in time", async () => {
    await open("ABCD");
    await ok("A", { type: "deal" });
    await drop("D");
    await later(WAIT.gone);
    const { vote } = await ok("A", absent("D"));
    await phones.D!.open();
    expect((await now()).vote).toBeNull();
    expect((await send("B", { type: "ballot", vote: vote!.id, yes: true })).error).toBe("vote_over");
    expect(await events()).toContainEqual({ type: "voteCancelled", player: "D" });
  });

  it("nudges someone slow after a minute, and allows a vote after two", async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    expect((await send("B", { type: "nudge", player: "A" })).error).toBe("too_soon");
    await later(WAIT.nudge);
    await ok("B", { type: "nudge", player: "A" });
    expect((await send("C", { type: "nudge", player: "A" })).error).toBe("too_fast");
    await settled(() => phones.A!.nudges.length === 1);
    expect([phones.B!.nudges, (await send("B", absent("A"))).error]).toEqual([[], "too_soon"]);
    await later(WAIT.idle);
    await ok("B", absent("A"));
  });

  it("does not let a missing player hold up the showdown", async () => {
    await open("AB");
    await ok("A", { type: "deal" });
    await ok("A", { type: "raise", player: "A", to: 500 });
    await ok("B", { type: "call", player: "B" });
    await drop("B");
    await later(WAIT.goneHeadsUp);
    await ok("A", { type: "claim", pot: 0, winners: ["B"] });
    expect((await ok("A", absent("B"))).state.seats.map((s) => s.stack)).toEqual([0, 1000]);
  });

  it("notices a phone that went silent without saying goodbye", async () => {
    await open("ABC");
    await runInDurableObject(table(), (_: unknown, ctx: DurableObjectState) => {
      for (const s of ctx.getWebSockets("B")) s.serializeAttachment({ player: "B", at: Date.now() - WAIT.silence - 1000 });
    });
    await runDurableObjectAlarm(table());
    expect(Object.keys((await now()).gone)).toEqual(["B"]);
  });
});

describe("votes", () => {
  it("needs more than half: a tie fails, and silence is not a yes", async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    const kick: TableCommand = { type: "startVote", kind: "kick", player: "C" };
    const first = await ok("A", kick);
    expect((await send("B", { type: "startVote", kind: "leave", player: "B" })).error).toBe("vote_open");
    expect((await send("C", { type: "ballot", vote: first.vote!.id, yes: false })).error).toBe("not_seated"); // it is about them
    expect((await ok("B", { type: "ballot", vote: first.vote!.id, yes: false })).vote).toBeNull(); // 1 to 1
    await ok("A", kick);
    await later(WAIT.vote);
    await runDurableObjectAlarm(table());
    expect((await now()).vote).toBeNull();
    expect((await events()).filter((e) => e.type === "vote").map((e) => e.passed)).toEqual([false, false]);
  });

  it("drops a vote about someone who has already gone, and never touches a seat it is not about", async () => {
    await open("ABCD");
    await ok("A", { type: "startVote", kind: "kick", player: "D" });
    await ok("D", { type: "leave", player: "D" });
    expect((await now()).vote).toBeNull();
    // A newcomer's row exists a moment before the table knows them. A stranger's command must not delete it.
    await env.DB.prepare("INSERT INTO game_players (game_id, user_id) VALUES (?, 'E')").bind(id).run();
    await send("F", { type: "nudge", player: "E" });
    expect(await env.DB.prepare("SELECT 1 AS here FROM game_players WHERE user_id = 'E'").first()).toEqual({ here: 1 });
    const { vote } = await ok("A", { type: "startVote", kind: "kick", player: "C" });
    await ok("B", { type: "ballot", vote: vote!.id, yes: true });
    expect((await call("C", "/games/current")).game).toBeNull(); // voted out before the first hand, so free again
  });

  it("lets someone who was away come back during a pause", async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    await later(WAIT.idle);
    const { vote } = await ok("B", { type: "startVote", kind: "absent", player: "A" });
    await ok("C", { type: "ballot", vote: vote!.id, yes: true });
    await ok("A", { type: "pause", on: true });
    expect((await ok("A", { type: "back", player: "A" })).state.seats[0]!.away).toBe(false);
  });

  it("keeps the chips of someone voted out, frees them to play elsewhere, and counts them at the end", async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    const { vote } = await ok("A", { type: "startVote", kind: "kick", player: "C" });
    await ok("B", { type: "ballot", vote: vote!.id, yes: true });
    expect((await now()).state.seats[2]).toMatchObject({ left: true, stack: 480 });
    expect((await call("C", "/games/current")).game).toBeNull();
    expect((await send("C", { type: "chat", text: "hey" })).error).toBe("not_seated");
    expect((await send("C", { type: "join", player: "C", after: "A" })).error).toBe("already_seated");
    await ok("A", { type: "fold", player: "A" });
    await ok("B", { type: "fold", player: "B" }); // so C, who has left, wins the blinds
    await ok("A", { type: "end" });
    const { result } = (await env.DB.prepare("SELECT result FROM games").first<{ result: string }>())!;
    expect((JSON.parse(result) as { players: { stack: number }[] }).players.reduce((n, p) => n + p.stack, 0)).toBe(1500);
  });
});

describe("extras with real cards", () => {
  it("lets the winner claim the seven-two bounty when most of the others confirm", async () => {
    await open("ABC");
    await ok("A", { type: "bounty", amount: 40 });
    for (const who of ["B", "C"]) await ok(who, { type: "answer", offer: (await now()).offer!.id, yes: true });
    await ok("A", { type: "deal" });
    await ok("A", { type: "fold", player: "A" });
    await ok("B", { type: "fold", player: "B" });
    expect((await send("B", { type: "startVote", kind: "bounty", player: "B" })).error).toBe("not_now");
    const { vote } = await ok("C", { type: "startVote", kind: "bounty", player: "C" });
    expect(vote).toMatchObject({ voters: ["A", "B"], yes: [] });
    await ok("A", { type: "ballot", vote: vote!.id, yes: true });
    const { state } = await ok("B", { type: "ballot", vote: vote!.id, yes: true });
    expect(state.seats.map((s) => s.stack)).toEqual([460, 450, 590]);
    expect((await ok("B", { type: "bounty", amount: 0 })).state.extras.bounty).toBe(0); // anyone may turn it off
  });

  it("asks everyone in the hand before running it twice, then asks about each board", async () => {
    await open("AB");
    await ok("A", { type: "deal" });
    await ok("A", { type: "raise", player: "A", to: 500 });
    await ok("B", { type: "call", player: "B" });
    await ok("A", { type: "runTwice" });
    const both = await ok("B", { type: "answer", offer: (await now()).offer!.id, yes: true });
    expect(both.state.hand!.pots.map((p) => p.board)).toEqual([1, 2]);
    for (const [pot, winner] of [[0, "A"], [1, "B"]] as const) for (const who of ["A", "B"]) await ok(who, { type: "claim", pot, winners: [winner] });
    expect((await now()).state.seats.map((s) => s.stack)).toEqual([500, 500]);
  });
});

describe("the host", () => {
  it("changes when the host is gone for two minutes, to the next player who is there", async () => {
    await open("ABCD");
    await drop("B");
    await drop("A");
    await later(WAIT.host - 5000);
    await runDurableObjectAlarm(table());
    expect((await now()).operatorId).toBe("A");
    await later(6000);
    await runDurableObjectAlarm(table());
    expect((await now()).operatorId).toBe("C");
    expect(await env.DB.prepare("SELECT operator_id FROM games").first()).toEqual({ operator_id: "C" });
    expect(await events()).toContainEqual({ type: "host", player: "C" });
    await phones.A!.open();
    expect((await send("A", { type: "end" })).error).toBe("not_host");
  });

  it("passes on when the host leaves", async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    await ok("A", { type: "fold", player: "A" });
    const { vote } = await ok("A", { type: "startVote", kind: "leave", player: "A" });
    await ok("B", { type: "ballot", vote: vote!.id, yes: true });
    const { operatorId } = await ok("C", { type: "ballot", vote: vote!.id, yes: true });
    expect(operatorId).toBe("B");
  });
});

describe("voice chat", () => {
  const on = { type: "voice", on: true, muted: false };
  const signal = (to: string) => ({ type: "voiceSignal", to, signal: { candidate: { candidate: "x", sdpMid: null, sdpMLineIndex: null, usernameFragment: null } } });
  const signals = (who: string) => phones[who]!.heard().filter((m) => m.type === "voiceSignal").length;

  it("is for seated players only, and stops at once for someone voted out", async () => {
    await open("ABC", true);
    phones.D = new Phone("D", id); // only watching
    await phones.D.open();
    for (const who of "ABCD") phones[who]!.say(on);
    await settled(() => phones.A!.talking() === "ABC" && phones.D!.talking() === "ABC");
    phones.D.say(signal("A"));
    phones.A!.say(signal("D"));
    phones.B!.say(signal("A"));
    await settled(() => signals("A") === 1);
    expect(signals("D")).toBe(0);

    const { vote } = await ok("A", { type: "startVote", kind: "kick", player: "C" });
    await ok("B", { type: "ballot", vote: vote!.id, yes: true });
    await settled(() => phones.A!.talking() === "AB" && phones.C!.talking() === "AB");
    phones.C!.say(on);
    phones.C!.say(signal("A"));
    phones.A!.say(signal("C"));
    phones.B!.say(signal("A"));
    await settled(() => signals("A") === 2);
    expect(signals("C")).toBe(0);
    expect(phones.A!.talking()).toBe("AB");
  });

  it("ends with the game", async () => {
    await open("AB", true);
    phones.A!.say(on);
    phones.B!.say(on);
    await settled(() => phones.B!.talking() === "AB");
    await ok("A", { type: "end" });
    await settled(() => phones.B!.talking() === "");
  });

  it("ignores a flood of muting, but never refuses to let someone leave", async () => {
    await open("AB", true);
    for (let i = 0; i < 300; i++) phones.A!.say({ ...on, muted: i % 2 === 0 });
    phones.A!.say({ type: "voice", on: false, muted: true });
    await settled(() => phones.B!.heard().filter((m) => m.type === "voice").length > 5 && phones.B!.talking() === "");
    expect(phones.B!.heard().filter((m) => m.type === "voice").length).toBeLessThan(30);
  });
});

describe("chat", () => {
  it("reaches everyone, survives a reconnect, is limited, and is gone after the game", async () => {
    await open("AB");
    await ok("A", { type: "chat", text: "  <b>nice</b>   hand " });
    await settled(() => phones.B!.chat.at(-1)?.text === "<b>nice</b> hand"); // text, never markup
    expect((await send("A", { type: "chat", text: "\u202e" })).error).toBe("bad_text");
    phones.B!.close();
    const again = new Phone("B", id);
    await again.open();
    expect(again.chat).toHaveLength(1);
    let refused = 0;
    for (let i = 0; i < 6; i++) if ((await send("A", { type: "chat", text: `${i}` })).error === "too_fast") refused++;
    expect(refused).toBeGreaterThan(0);
    await ok("A", { type: "end" });
    const last = new Phone("B", id);
    await last.open();
    expect(last.chat).toEqual([]);
    again.close();
    last.close();
  });

  it("never sends an email address to any phone", async () => {
    await open("ABC");
    await ok("A", { type: "deal" });
    for (const phone of Object.values(phones)) expect(phone.received.join()).not.toContain("@");
  });
});
