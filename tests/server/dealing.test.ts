import { applyD1Migrations, runDurableObjectAlarm, runInDurableObject, type D1Migration } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checkHand, chooseNumber, commitTo, dealtTo, type Promised } from "../../src/cards/check";
import { options } from "../../src/engine/engine";
import { createApp } from "../../src/server/app";
import { signIn } from "../../src/server/accounts";
import type { Dealt } from "../../src/server/dealer";
import type { GameView, HandRecord, PlayerStats, LiveMessage, LogEntry, TableCommand, TableMode, TableView } from "../../src/shared/games";

const env = rawEnv as unknown as PokerWiseEnv & { TEST_MIGRATIONS: D1Migration[] };
const ORIGIN = "https://pokerwise.test";
const app = createApp();
const bindings = { DB: env.DB, TABLES: env.TABLES, LEDGER: env.LEDGER };
const cookies: Record<string, string> = {};
const TOKEN = "abcdefghijklmnopqrstuv";

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.prepare(`INSERT INTO ledger_entries VALUES (1, 'semester_started', NULL, '{"seq":1,"at":0,"by":{"id":"x","name":"x"},"type":"semester_started","name":"Test term"}', 'x')`).run();
});
beforeEach(async () => {
  await env.DB.batch(["game_stats", "screens", "hands", "game_players", "games", "sessions", "users"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  for (const id of "ABCDEFW") cookies[id] = `__Host-session=${await signIn(env.DB, { id, sub: id, email: `${id}@test.iitr.ac.in`, name: `Invented ${id}` }, Date.now())}`;
  phones.clear();
});

/** One device, and every byte it was ever sent. */
class Device {
  received: string[] = [];
  game!: TableView;
  socket: WebSocket | null = null;
  /** How this phone behaves while a hand is dealt. */
  manners: "good" | "never commits" | "never reveals" = "good";
  #numbers = new Map<string, string>();
  #promised = new Map<string, Promised>();
  constructor(readonly who: string | null) {}

  async open() {
    this.game = undefined!;
    const path = this.who === null ? `/api/screens/${TOKEN}/live` : `/api/games/${id}/live`;
    const response = await app.request(`${ORIGIN}${path}`, { headers: { cookie: cookies[this.who ?? ""] ?? "", origin: ORIGIN, upgrade: "websocket" } }, bindings);
    expect(response.status).toBe(101);
    const socket = response.webSocket!;
    socket.addEventListener("message", ({ data }) => void this.#hear(data as string));
    socket.accept();
    this.socket = socket;
    await until(() => this.game !== undefined);
  }
  close() {
    this.socket?.close(1000, "bye");
    this.socket = null;
  }
  async #hear(data: string) {
    this.received.push(data);
    const message = JSON.parse(data) as LiveMessage;
    if (message.type !== "game") return;
    this.game = message.game;
    const { seal } = message.game;
    if (!seal || !this.who || !seal.asked.includes(this.who)) return;
    if (!this.#numbers.has(seal.handId)) this.#numbers.set(seal.handId, chooseNumber());
    if (seal.stage === "reveal") this.#promised.set(seal.handId, { roots: seal.roots, order: seal.order, commits: seal.commits });
    const value = this.#numbers.get(seal.handId)!;
    if (seal.stage === "commit" && this.manners !== "never commits") this.say({ type: "commit", handId: seal.handId, value: await commitTo(value) });
    if (seal.stage === "reveal" && this.manners === "good") this.say({ type: "reveal", handId: seal.handId, value });
  }
  say(message: object) {
    this.socket?.send(JSON.stringify(message));
  }
  /** The same check the browser runs. */
  check() {
    const { fair, board, shown, mine, board2, rabbit } = this.game.cards!;
    const promised = this.#promised.get(fair.handId);
    const part = this.who && promised && fair.commits[this.who] ? { player: this.who, value: this.#numbers.get(fair.handId)!, promised } : null;
    return checkHand(fair, part, { mine: this.who && mine ? { player: this.who, cards: mine } : null, board, shown, board2, rabbit });
  }
}

let id = "";
const phones = new Map<string, Device>();
const phone = (who: string) => phones.get(who)!;
async function until(done: () => boolean, what = "") {
  for (let i = 0; i < 2000 && !done(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(done(), what).toBe(true);
}
async function call(who: string, path: string, body?: unknown) {
  const init = { method: body === undefined ? "GET" : "POST", headers: { cookie: cookies[who] ?? "", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await app.request(`${ORIGIN}/api${path}`, init, bindings);
  const text = await response.text();
  phones.get(who)?.received.push(text); // answers, refusals and history count as things a device was sent
  return { status: response.status, ...(JSON.parse(text) as { game: GameView; error?: string; entries: LogEntry[] }) };
}
const now = async (who = "A") => (await call(who, `/games/${id}`)).game;
const send = async (who: string, command: TableCommand) => call(who, `/games/${id}/commands`, { id: crypto.randomUUID(), turn: (await now(who)).turn, command });
const ok = async (who: string, command: TableCommand) => {
  const result = await send(who, command);
  expect(result.error, `${who} ${command.type}`).toBeUndefined();
  return result.game;
};
const table = () => env.TABLES.get(env.TABLES.idFromName(id));
const inside = <T>(look: (ctx: DurableObjectState) => T) => runInDurableObject(table(), (_: unknown, ctx: DurableObjectState) => look(ctx));
const secret = () => inside((ctx) => ctx.storage.kv.get<{ dealt?: Dealt }>("secret"));
/** Makes whatever the table is waiting for due now. */
const hurry = async () => {
  await inside((ctx) => {
    const saved = ctx.storage.kv.get<{ seal: { until: number } | null; runOutAt: number | null }>("game")!;
    if (saved.seal) saved.seal.until = 0;
    if (saved.runOutAt !== null) saved.runOutAt = 0;
    ctx.storage.kv.put("game", saved);
  });
  await runDurableObjectAlarm(table());
};

async function open(letters: string, mode: TableMode = "online", extra: object = {}) {
  ({ id } = (await call(letters[0]!, "/games", { mode, players: [letters[0]], firstDealer: letters[0], buyIn: 500, blinds: { smallBlind: 10, bigBlind: 20, ante: 0 }, place: "", tournament: null, straddles: false, twice: false, voice: false, ...extra })).game);
  for (const [i, who] of [...letters].entries()) {
    phones.set(who, new Device(who));
    await phone(who).open();
    if (i > 0) await ok(who, { type: "join", player: who, after: letters[i - 1]! });
  }
}
const deal = async (who = "A") => {
  const { state } = await now();
  await ok(who, { type: "deal" });
  await until(() => [...phones.values()].every((p) => !p.socket || (p.game.state.handNumber === state.handNumber + 1 && p.game.cards !== null)), "dealt");
};

describe("dealing", () => {
  it("deals a hand that every phone can prove", async () => {
    await open("ABC");
    await deal();
    for (const who of "ABC") {
      const p = phone(who);
      expect(p.game.cards!.mine).toHaveLength(2);
      expect(p.game.cards!.mine!.map((c) => c.dealt)).toEqual(dealtTo(p.game.cards!.fair, who));
      expect(await p.check()).toEqual({ ok: true, cards: 2, took: true });
    }
    expect(phone("A").game.cards!.fair.order).toEqual(["B", "C", "A"]); // from the dealer's left
    expect(phone("A").game.undoSteps).toBe(0);
    expect((await send("A", { type: "undo" })).error).toBe("not_now");
  });

  it("leaves out a phone that never answers", async () => {
    await open("ABC");
    phone("B").manners = "never commits";
    await ok("A", { type: "deal" });
    await until(() => phone("A").game.seal !== null);
    await hurry();
    await until(() => phone("A").game.cards !== null);
    expect(Object.keys(phone("A").game.cards!.fair.commits).sort()).toEqual(["A", "C"]);
    await until(() => phone("B").game.cards?.mine?.length === 2); // still gets cards
    expect(await phone("B").check()).toEqual({ ok: true, cards: 2, took: false }); // and is told it took no part
    expect((await call("A", `/games/${id}/log`)).entries.flatMap((e) => e.events)).toContainEqual({ type: "leftOut", player: "B" });
  });

  it("scraps the deal and starts again with new decks when a phone promises but does not reveal", async () => {
    await open("ABC");
    phone("B").manners = "never reveals";
    await ok("A", { type: "deal" });
    await until(() => phone("A").game.seal?.stage === "reveal");
    const first = phone("A").game.seal!;
    await hurry();
    await until(() => phone("A").game.cards !== null);
    const { fair } = phone("A").game.cards!;
    expect(fair.handId).not.toBe(first.handId);
    expect([fair.roots.A === first.roots.A, Object.keys(fair.commits).sort()]).toEqual([false, ["A", "C"]]);
    expect(phone("A").game.state.handNumber).toBe(1);
    expect((await call("A", `/games/${id}/log`)).entries.flatMap((e) => e.events)).toContainEqual({ type: "redeal", player: "B" });
  });

  it("says so when players change during the shuffle, and stops dealing while paused", async () => {
    await open("ABC");
    phone("C").manners = "never commits";
    await ok("A", { type: "deal" });
    await until(() => phone("A").game.seal !== null);
    await ok("B", { type: "sitOut", player: "B" });
    phone("C").manners = "good";
    await hurry();
    await until(() => phone("A").game.cards !== null);
    expect(phone("A").game.cards!.fair.order.sort()).toEqual(["A", "C"]);
    expect((await call("A", `/games/${id}/log`)).entries.flatMap((e) => e.events)).toContainEqual({ type: "playersChanged" });
    const actor = (await now()).state.hand!.toAct!;
    await ok(actor, { type: "fold", player: actor });
    phone("C").manners = "never commits";
    await ok("A", { type: "deal" });
    const paused = await ok("A", { type: "pause", on: true });
    expect([paused.seal, paused.state.phase, await secret()]).toEqual([null, "between", undefined]);
  });

  it("deals nothing when no phone takes part", async () => {
    await open("AB");
    phone("A").manners = phone("B").manners = "never reveals";
    await ok("A", { type: "deal" });
    for (let i = 0; i < 4 && (await now()).seal; i++) {
      await until(() => phone("A").game.seal?.stage !== "commit" || phone("A").game.seal === null);
      await hurry();
    }
    const after = await now();
    expect([after.seal, after.cards, after.state.handNumber]).toEqual([null, null, 0]);
  });

  it("ignores numbers from people who are not asked, and second thoughts", async () => {
    await open("AB");
    const watcher = new Device("W");
    await watcher.open();
    phone("B").manners = "never commits";
    await ok("A", { type: "deal" });
    await until(() => phone("B").game.seal !== null);
    const { handId } = phone("B").game.seal!;
    watcher.say({ type: "commit", handId, value: "0".repeat(64) });
    phone("B").say({ type: "commit", handId: crypto.randomUUID(), value: "0".repeat(64) });
    phone("B").say({ type: "commit", handId, value: "short" });
    phone("B").say({ type: "commit", handId, value: await commitTo("11".repeat(32)) });
    phone("B").say({ type: "commit", handId, value: await commitTo("22".repeat(32)) });
    await until(() => phone("B").game.seal?.stage === "reveal");
    phone("B").say({ type: "reveal", handId, value: "22".repeat(32) });
    phone("B").say({ type: "reveal", handId, value: "11".repeat(32) });
    await until(() => phone("A").game.cards !== null);
    expect(phone("A").game.cards!.fair.values.B).toBe("11".repeat(32));
    watcher.close();
  });
});

describe("showdown", () => {
  it("turns all-in hands face up, deals the board street by street, and gives the pot to the best hand", async () => {
    await open("AB");
    await deal();
    await ok("A", { type: "raise", player: "A", to: 500 });
    await ok("B", { type: "call", player: "B" });
    const boards = [];
    for (let i = 0; i < 4; i++) {
      const { cards, state } = await now();
      boards.push(cards!.board.length);
      expect(Object.keys(cards!.shown).sort()).toEqual(["A", "B"]);
      if (state.phase === "between") break;
      await hurry();
    }
    expect(boards).toEqual([0, 3, 4, 5]);
    const { state } = await now();
    expect(state.phase).toBe("between");
    expect(state.seats.reduce((n, s) => n + s.stack, 0)).toBe(1000);
    expect(await secret()).toBeUndefined();
    await until(() => phone("A").game.cards?.board.length === 5);
    expect(await phone("A").check()).toEqual({ ok: true, cards: 9, took: true });
  });

  it("lets a beaten or unseen player show later, but only their real cards", async () => {
    await open("ABC");
    await deal();
    const own = phone("C").game.cards!.mine!;
    const theirs = phone("B").game.cards!.mine!;
    expect((await send("C", { type: "show", cards: own })).error).toBe("not_now"); // not during the hand
    await ok("A", { type: "fold", player: "A" });
    await ok("B", { type: "fold", player: "B" });
    expect(Object.keys((await secret())!.dealt!.holes)).toEqual([]); // only the board that never came is kept, for a rabbit hunt
    for (const cards of [theirs, [own[1]!, own[0]!], [{ ...own[0]!, card: own[0]!.card === "As" ? "Ad" : "As" }, own[1]!]]) {
      expect((await send("C", { type: "show", cards })).error).toBe("bad_cards");
    }
    const after = await ok("C", { type: "show", cards: own });
    expect(after.cards!.shown.C).toEqual(own);
    expect((await send("C", { type: "show", cards: own })).error).toBe("not_now");
  });
});

describe("extras", () => {
  const agree = async (who: string) => ok(who, { type: "answer", offer: (await now()).offer!.id, yes: true });

  it("runs the board twice when both agree, and every card still proves its place", async () => {
    await open("AB", "online", { twice: true });
    await deal();
    await ok("A", { type: "raise", player: "A", to: 500 });
    const asked = await ok("B", { type: "call", player: "B" });
    expect(asked.offer).toMatchObject({ kind: "twice", asked: ["A", "B"], yes: [] });
    await hurry(); // the board waits for the answer
    expect((await now()).cards!.board).toHaveLength(0);
    await agree("A");
    await agree("B");
    for (let i = 0; i < 8 && (await now()).state.phase === "showdown"; i++) await hurry();
    const { cards, state } = await now();
    expect([cards!.board.length, cards!.board2.length, state.phase]).toEqual([5, 5, "between"]);
    expect(state.hand!.pots.map((p) => [p.amount, p.board])).toEqual([[500, 1], [500, 2]]);
    await until(() => phone("A").game.cards?.board2.length === 5);
    expect(await phone("A").check()).toEqual({ ok: true, cards: 14, took: true });
  });

  it("runs it once when someone says no", async () => {
    await open("AB", "online", { twice: true });
    await deal();
    await ok("A", { type: "raise", player: "A", to: 500 });
    await ok("B", { type: "call", player: "B" });
    await ok("B", { type: "answer", offer: (await now()).offer!.id, yes: false });
    for (let i = 0; i < 4; i++) await hurry();
    const { cards, state } = await now();
    expect([cards!.board.length, cards!.board2.length, state.phase]).toEqual([5, 0, "between"]);
  });

  it("turns over the cards that would have come, with proof, for players of that hand only", async () => {
    await open("ABC");
    const watcher = new Device("W");
    phones.set("W", watcher);
    await watcher.open();
    await deal();
    await ok("A", { type: "fold", player: "A" });
    const early = await ok("B", { type: "fold", player: "B" });
    expect(early.mayRabbit).toBe(true);
    expect(Object.keys((await secret())!.dealt!.holes)).toEqual([]); // nobody's own cards are kept
    expect((await send("W", { type: "rabbit" })).error).toBe("not_seated");
    const after = await ok("A", { type: "rabbit" });
    expect([after.cards!.rabbit.length, after.mayRabbit, await secret()]).toEqual([5, false, undefined]);
    await until(() => phone("B").game.cards?.rabbit.length === 5);
    expect(await phone("B").check()).toMatchObject({ ok: true, took: true });
  });

  it("needs a yes from everyone for a bomb pot, and starts it at the flop", async () => {
    await open("ABC");
    await ok("A", { type: "bomb", amount: 40 });
    expect((await send("B", { type: "bounty", amount: 40 })).error).toBe("offer_open");
    await agree("B");
    expect((await now()).state.extras.bomb).toBe(0);
    await agree("C");
    expect((await now()).state.extras.bomb).toBe(40);
    await deal();
    const { state, cards } = await now();
    expect([state.hand!.street, state.seats.map((s) => s.stack), cards!.board.length]).toEqual(["flop", [460, 460, 460], 3]);
  });

  it("collects the seven-two bounty by itself when the winner shows it", async () => {
    await open("AB");
    await ok("A", { type: "bounty", amount: 40 });
    await agree("B");
    await deal();
    // Real decks rarely give seven-two, so put it where the shown cards are read.
    const shown = (cards: string[]) =>
      inside((ctx) => {
        const saved = ctx.storage.kv.get<{ cards: { shown: Record<string, { card: string }[]> } }>("game")!;
        saved.cards.shown.B = cards.map((card) => ({ card }));
        ctx.storage.kv.put("game", saved);
      });
    await ok("A", { type: "fold", player: "A" });
    await shown(["7h", "2c"]);
    const before = (await now()).state.seats.map((s) => s.stack);
    await runInDurableObject(table(), (t: unknown, ctx: DurableObjectState) => {
      const saved = ctx.storage.kv.get<object>("game")!;
      (t as { payBounty: (s: object, e: object[]) => void }).payBounty(saved, []);
      ctx.storage.kv.put("game", saved);
    });
    expect((await now()).state.seats.map((s) => s.stack)).toEqual([before[0]! - 40, before[1]! + 40]);
  });

  it("throws reach everyone, but not too many", async () => {
    await open("AB");
    let refused = 0;
    for (let i = 0; i < 6; i++) if ((await send("A", { type: "throw", at: "B", what: "tomato" })).error === "too_fast") refused++;
    expect(refused).toBe(2);
    await until(() => phone("B").received.filter((m) => m.includes('"throw"')).length === 4);
    expect((await call("A", `/games/${id}/log`)).entries.flatMap((e) => e.events.map((x) => x.type))).not.toContain("throw");
  });

  it("plays a tournament to the end, raising the blinds by the clock", async () => {
    await open("ABC", "online", { tournament: { minutes: 10, rebuys: false } });
    await deal();
    expect((await now()).clock).toMatchObject({ level: 1, minutes: 10 });
    expect((await send("A", { type: "blinds", blinds: { smallBlind: 1, bigBlind: 2, ante: 0 } })).error).toBe("not_now");
    await ok("A", { type: "fold", player: "A" });
    await ok("B", { type: "fold", player: "B" });
    await inside((ctx) => {
      const saved = ctx.storage.kv.get<{ clock: { since: number } }>("game")!;
      saved.clock.since -= 21 * 60_000;
      ctx.storage.kv.put("game", saved);
    });
    await deal();
    expect([(await now()).clock!.level, (await now()).state.blinds.bigBlind]).toEqual([3, 40]);
    for (let step = 0; step < 200; step++) {
      const { state } = await now();
      if (state.phase === "betting") {
        const o = options(state)!;
        await runInDurableObject(table(), (t: unknown) => (t as { recent: Map<string, unknown> }).recent.clear());
        await ok(o.player, o.raise ? { type: "raise", player: o.player, to: o.raise.max } : o.canCheck ? { type: "check", player: o.player } : { type: "call", player: o.player });
      } else if (state.phase === "showdown") await hurry();
      else if (state.seats.filter((s) => s.stack > 0).length === 1) break;
      else await deal();
    }
    await ok("A", { type: "end" });
    const row = await env.DB.prepare("SELECT body FROM ledger_entries WHERE ref = ?").bind(id).first<{ body: string }>();
    const entry = JSON.parse(row!.body) as { tournament: boolean; players: { stack: number; boughtIn: number }[] };
    expect(entry.tournament).toBe(true);
    expect(entry.players.map((p) => p.stack - p.boughtIn).sort((a, b) => a - b)).toEqual([-500, -500, 1000]);
  });
});

describe("secrecy", () => {
  it("over many hands, no device is ever sent a card it may not see", async () => {
    await open("ABCDE", "table-screen");
    const watcher = new Device("W");
    phones.set("W", watcher);
    await watcher.open();
    expect((await call("A", `/screens/${TOKEN}`, {})).status).toBe(200);
    const screen = new Device(null);
    await screen.open();
    const devices = [...phones.values(), screen];

    let seed = 11;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    /** The salt of every card ever dealt, and who has been allowed to see it. A salt cannot be guessed, so finding one means the card was sent. */
    const cards = new Map<string, { card: string; allowed: Set<Device> }>();
    let showdowns = 0;
    let hidden = 0;

    for (let hand = 0; hand < 25; hand++) {
      const state = (await now()).state;
      for (const s of state.seats) if (s.stack < 60) await ok(s.id, { type: "rebuy", player: s.id, amount: 500 });
      const before = (await now()).state.handNumber;
      await runInDurableObject(table(), (t: unknown) => (t as { recent: Map<string, unknown> }).recent.clear()); // robots tap faster than people may
      await ok("ABCDE"[rnd(5)]!, { type: "deal" });
      await until(() => phone("A").game.state.handNumber === before + 1, "next hand");
      const { dealt } = (await secret())!;
      for (const [player, two] of Object.entries(dealt!.holes)) for (const c of two) cards.set(c.salt, { card: c.card, allowed: new Set([phone(player)]) });
      for (const c of dealt!.board) cards.set(c.salt, { card: c.card, allowed: new Set() });

      let latest: TableView | null = null; // the answer to one move is the view for the next
      for (let step = 0; step < 80; step++) {
        const view = latest ?? (await now("ABCDE"[rnd(5)]!));
        latest = null;
        // What is public now may be known to everyone.
        for (const c of [...view.cards!.board, ...Object.values(view.cards!.shown).flat()]) cards.get(c.salt)!.allowed = new Set(devices);
        if (view.state.phase === "between") break;
        if (view.state.phase === "showdown") {
          await hurry();
          continue;
        }
        if (rnd(12) === 0) {
          const p = phone("ABCDE"[rnd(5)]!); // a refresh in the middle of the hand
          p.close();
          await p.open();
        }
        if (rnd(10) === 0) {
          for (const who of ["W", "ABCDE"[rnd(5)]!]) {
            await call(who, `/games/${id}/log`);
            await send(who, { type: "raise", player: view.state.hand!.toAct!, to: 1 }); // refused, with the table as it stands
            await send(who, { type: "claim", pot: 0, winners: [who] });
          }
        }
        const o = options(view.state)!;
        const r = rnd(10);
        const command: TableCommand = o.raise && r < 2 ? { type: "raise", player: o.player, to: r === 0 ? o.raise.max : o.raise.min } : o.canCheck ? { type: "check", player: o.player } : { type: r > 7 ? "fold" : "call", player: o.player };
        const answer = await call(o.player, `/games/${id}/commands`, { id: crypto.randomUUID(), turn: view.turn, command });
        expect(answer.error).toBeUndefined();
        latest = answer.game;
      }
      const end = await now();
      for (const c of [...end.cards!.board, ...Object.values(end.cards!.shown).flat()]) cards.get(c.salt)!.allowed = new Set(devices);
      expect(end.state.phase).toBe("between");
      if (Object.keys(end.cards!.shown).length > 1) showdowns++;
    }

    await new Promise((r) => setTimeout(r, 50));
    for (const device of devices) {
      const everything = device.received.join("\n");
      for (const [salt, { card, allowed }] of cards) {
        if (allowed.has(device)) continue;
        hidden++;
        if (everything.includes(salt)) throw new Error(`${device.who ?? "the screen"} was sent ${card}`);
      }
      // Cards only ever travel with their salt or inside a public log entry, so a bare hidden card has nowhere to hide.
      expect(everything).not.toMatch(/"(holes|dealt"?:\{|sealed|secret)"/);
    }
    expect(showdowns).toBeGreaterThan(5);
    expect(hidden).toBeGreaterThan(500);
    screen.close();

    // Nor may anything hidden rest in the log or in the finished hands.
    await ok("A", { type: "end" });
    const stored = [
      ...(await inside((ctx) => ctx.storage.sql.exec<{ events: string }>("SELECT events FROM log").toArray().map((r) => r.events))),
      ...(await env.DB.prepare("SELECT body FROM hands").all<{ body: string }>()).results.map((r) => r.body),
    ].join("\n");
    for (const [salt, { card, allowed }] of cards) if (allowed.size < devices.length && stored.includes(salt)) throw new Error(`${card} was stored`);
    expect(await secret()).toBeUndefined();
  }, 60_000);

  it("a table screen needs a player's say-so, and learns nobody's cards", async () => {
    await open("AB", "table-screen");
    expect((await call("nobody", `/screens/${TOKEN}`)).game).toBeNull();
    expect((await call("nobody", `/screens/${TOKEN}`, {})).status).toBe(401);
    expect((await call("W", `/screens/${TOKEN}`, {})).status).toBe(404); // W is at no table
    await call("B", `/screens/${TOKEN}`, {});
    await deal();
    const { game } = await call("nobody", `/screens/${TOKEN}`);
    expect([game.id, game.cards!.mine, JSON.stringify(game).includes("@")]).toEqual([id, null, false]);
  });
});

it("files every finished hand once, with its moves and the cards people saw", async () => {
  await open("ABC");
  for (let hand = 0; hand < 4; hand++) {
    await deal();
    for (;;) {
      const { state } = await now();
      if (state.phase !== "betting") break;
      await ok(state.hand!.toAct!, { type: "fold", player: state.hand!.toAct! });
    }
  }
  await ok("A", { type: "end" });
  const { results } = await env.DB.prepare("SELECT number, body FROM hands ORDER BY number").all<{ number: number; body: string }>();
  expect(results.map((r) => r.number)).toEqual([1, 2, 3, 4]);
  const record = JSON.parse(results[0]!.body) as HandRecord;
  expect(record).toMatchObject({ mode: "online", button: "A", dealt: ["A", "B", "C"], seats: ["A", "B", "C"].map((id) => ({ id, stack: 500, boughtIn: 500 })) });

  // What everyone may know, and what only the players may.
  expect(await call("W", `/games/${id}/summary`)).toMatchObject({ hands: 4, biggestPot: 20, awards: [] });
  expect((await call("W", `/games/${id}/hands`)).status).toBe(404);
  expect((await call("W", `/games/${id}/log`)).status).toBe(404);
  expect((await call("B", `/games/${id}/hands`)).status).toBe(200);
  const stats = async (who: string) => (await call(who, "/players/B/stats")) as unknown as PlayerStats;
  expect((await stats("B")).style).toMatchObject({ hands: 4, joined: 0 });
  expect(await stats("A")).toMatchObject({ biggestPot: 20, style: null });
  await app.request(`${ORIGIN}/api/me`, { method: "PATCH", headers: { cookie: cookies.B!, origin: ORIGIN }, body: JSON.stringify({ shareStyle: true }) }, bindings);
  expect((await stats("A")).style).toMatchObject({ hands: 4 });
  expect(record.events.map((e) => e.type)).toEqual(["dealt", "smallBlind", "bigBlind", "fold", "fold", "returned", "won"]);
  expect(results[0]!.body.length).toBeLessThan(8000);
});

it("filed hands with real cards leave out what was undone", async () => {
  await open("AB", "real-cards-own-phones");
  await ok("A", { type: "deal" });
  await ok("A", { type: "raise", player: "A", to: 60 });
  await ok("A", { type: "undo" });
  await ok("A", { type: "fold", player: "A" });
  await ok("A", { type: "end" });
  const { results } = await env.DB.prepare("SELECT body FROM hands").all<{ body: string }>();
  expect(results).toHaveLength(1);
  expect((JSON.parse(results[0]!.body) as HandRecord).events.map((e) => e.type)).toEqual(["dealt", "bigBlind", "smallBlind", "fold", "returned", "won"]);
});

