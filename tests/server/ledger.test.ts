import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import { beforeAll, expect, it } from "vitest";
import { balances, readBook } from "../../src/ledger/book";
import { checkLedger } from "../../src/ledger/chain";
import { createApp } from "../../src/server/app";
import { signIn } from "../../src/server/accounts";
import type { GameView, TableCommand } from "../../src/shared/games";
import type { LedgerAction, LedgerResponse } from "../../src/shared/ledger-api";

const env = rawEnv as unknown as PokerWiseEnv & { TEST_MIGRATIONS: D1Migration[] };
const ORIGIN = "https://pokerwise.test";
const app = createApp();
const cookies: Record<string, string> = {};
const bindings = { DB: env.DB, TABLES: env.TABLES, LEDGER: env.LEDGER, ADMIN_ID: "A" };

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  for (const id of "ABCDEF") cookies[id] = `__Host-session=${await signIn(env.DB, { id, sub: id, email: `${id}@test.iitr.ac.in`, name: `Invented ${id}` }, Date.now())}`;
});

async function call(who: string, path: string, body?: unknown) {
  const init = { method: body === undefined ? "GET" : "POST", headers: { cookie: cookies[who] ?? "", origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await app.request(`${ORIGIN}/api${path}`, init, bindings);
  return { status: response.status, ...((await response.json()) as LedgerResponse & { error?: string; game: GameView }) };
}
const act = (who: string, action: LedgerAction) => call(who, "/ledger", action);
const ledger = async () => {
  const { entries, proposals, live } = await call("F", "/ledger");
  return { entries, proposals, live, book: readBook(entries.map((e) => e.entry)) };
};
const refused = async (who: string, action: LedgerAction, problem: string) => {
  const before = (await ledger()).entries.length;
  expect(await act(who, action)).toMatchObject({ status: 409, error: problem });
  expect((await ledger()).entries).toHaveLength(before);
};
const row = (id: string, boughtIn: number, stack: number) => ({ id, boughtIn, stack });
const record = (players: ReturnType<typeof row>[]): LedgerAction => ({ type: "record", game: crypto.randomUUID(), place: "", players });
const propose = (result: number, players: ReturnType<typeof row>[]): LedgerAction & { id: string } => ({ type: "propose", id: crypto.randomUUID(), result, reason: "typed it wrong", players });
const net = async () => Object.fromEntries(balances((await ledger()).book.open!.games).map((b) => [b.id, b.change]));

// One story, in order, because the ledger can only grow.
it("only an admin can start a semester, and nothing can be recorded before one", async () => {
  await refused("B", { type: "startSemester", name: "Term one" }, "not_admin");
  await refused("A", record([row("A", 500, 600), row("B", 500, 400)]), "no_semester");
  const game = { mode: "real-cards-one-phone", players: ["A", "B"], firstDealer: "A", buyIn: 500, blinds: { smallBlind: 10, bigBlind: 20, ante: 0 }, place: "", tournament: null, straddles: false, twice: false, voice: false };
  expect(await call("A", "/games", game)).toMatchObject({ status: 409, error: "no_semester" });
  await refused("A", { type: "startSemester", name: " \u202e " }, "bad_text");
  expect((await act("A", { type: "startSemester", name: " Term  one " })).status).toBe(200);
  expect((await ledger()).book.open!.name).toBe("Term one");
  await refused("A", { type: "startSemester", name: "Term two" }, "semester_open");
});

it("the first admin appoints the backup by picking a player, and only they can", async () => {
  await refused("B", { type: "appointBackup", player: "B" }, "not_admin");
  await refused("A", { type: "appointBackup", player: "A" }, "no_change");
  await refused("A", { type: "appointBackup", player: "nobody" }, "unknown_player");
  await act("A", { type: "appointBackup", player: "B" });
  expect(await call("B", "/me")).toMatchObject({ user: { admin: "backup" } });
  await refused("B", { type: "appointBackup", player: "C" }, "not_admin");
});

it("records a game typed in by hand, once, and only when it adds up to zero", async () => {
  await refused("A", record([row("A", 500, 600), row("B", 500, 401)]), "not_zero");
  await refused("C", record([row("A", 500, 600), row("B", 500, 400)]), "not_in_game");
  await refused("A", record([row("A", 500, 600), row("A", 500, 400)]), "unknown_player");
  expect((await act("A", { ...record([]), players: [row("A", 500.5, 500), row("B", 500, 500.5)] } as LedgerAction)).status).toBe(400);
  const action = record([row("A", 500, 650), row("B", 1000, 850), row("C", 500, 500)]);
  await act("A", action);
  await act("A", action); // sent twice
  await refused("A", { ...action, players: [row("A", 500, 400), row("C", 500, 600)] } as LedgerAction, "already_recorded"); // new figures, old id
  expect((await ledger()).book.open!.games).toHaveLength(1);
  expect(await net()).toEqual({ A: 150, C: 0, B: -150 });
});

it("records a finished table by itself", async () => {
  const blinds = { smallBlind: 10, bigBlind: 20, ante: 0 };
  let { game } = await call("D", "/games", { mode: "real-cards-one-phone", players: ["D", "E"], firstDealer: "D", buyIn: 500, blinds, place: "Common room", tournament: null, straddles: false, twice: false, voice: false });
  const send = async (command: TableCommand) => ({ game } = await call("D", `/games/${game.id}/commands`, { id: crypto.randomUUID(), turn: game.turn, command }));
  await send({ type: "deal" });
  await send({ type: "fold", player: "D" });
  expect((await ledger()).live).toEqual([]); // only admins are told
  expect((await call("A", "/ledger")).live).toEqual([{ startedAt: expect.any(Number), host: { id: "D", name: "Invented D" } }]);
  // Someone at the table tries to get their own figures in first.
  await refused("E", { type: "record", game: game.id, place: "", players: [row("D", 500, 0), row("E", 500, 1000)] }, "already_recorded");
  await refused("A", { type: "closeSemester", name: "Term one" }, "still_busy");
  await send({ type: "end" });
  const { result } = (await ledger()).book.open!.games[1]!;
  expect(result).toMatchObject({ mode: "real-cards-one-phone", place: "Common room", hands: 1, host: { id: "D" }, players: [{ id: "D", stack: 490 }, { id: "E", stack: 510 }] });
});

it("lets players of a game object, and take it back", async () => {
  const seq = (await ledger()).book.open!.games[0]!.seq;
  await refused("D", { type: "object", result: seq, reason: "hm" }, "not_in_game");
  await refused("C", { type: "object", result: seq, reason: "  " }, "bad_text");
  await refused("C", { type: "object", result: 999, reason: "hm" }, "not_found");
  await act("C", { type: "object", result: seq, reason: "I had 480" });
  await refused("C", { type: "object", result: seq, reason: "again" }, "already_objected");
  const objection = (await ledger()).book.open!.games[0]!.objections[0]!;
  await refused("B", { type: "withdrawObjection", objection: objection.seq }, "not_found");
  await act("C", { type: "withdrawObjection", objection: objection.seq });
  expect((await ledger()).book.open!.games[0]!.objections[0]!.open).toBe(false);
  await act("C", { type: "object", result: seq, reason: "I did have 480" });
});

it("corrects a result only when everyone it affects agrees, as a new entry", async () => {
  const game = (await ledger()).book.open!.games[0]!;
  const right = [row("A", 500, 670), row("B", 1000, 850), row("C", 500, 480)];
  await refused("D", propose(game.seq, right), "not_in_game");
  await refused("A", propose(game.seq, [row("A", 500, 670), row("B", 1000, 850), row("C", 500, 500)]), "not_zero");
  await refused("A", propose(game.seq, [row("A", 500, 650), row("B", 1000, 850)]), "unknown_player");
  await refused("A", propose(game.seq, [row("A", 500, 650), row("B", 1000, 850), row("C", 500, 500)]), "no_change");
  // Figures of someone whose balance stays the same still need their agreement.
  const sly = propose(game.seq, [row("A", 500, 651), row("B", 1000, 849), row("C", 9000, 9000)]);
  await act("A", sly);
  await act("B", { type: "answer", proposal: sly.id, answer: "approve" });
  expect((await ledger()).proposals[0]!.changes.map((c) => c.id)).toEqual(["A", "B", "C"]);
  await act("C", { type: "answer", proposal: sly.id, answer: "decline" });
  expect((await call("F", "/ledger")).lapsed[0]).toMatchObject({ id: sly.id, outcome: "declined", declinedBy: { id: "C" } });

  const proposal = propose(game.seq, right);
  await act("B", proposal); // B is not affected, so this approves nothing yet
  expect((await ledger()).proposals[0]!.approvals).toEqual([]);
  await refused("A", propose(game.seq, right), "correction_waiting");
  await refused("A", { type: "closeSemester", name: "Term one" }, "still_busy");
  await refused("B", { type: "answer", proposal: proposal.id, answer: "approve" }, "not_affected");
  await refused("A", { type: "answer", proposal: proposal.id, answer: "withdraw" }, "not_affected");
  await act("A", { type: "answer", proposal: proposal.id, answer: "approve" });
  await act("A", { type: "answer", proposal: proposal.id, answer: "approve" }); // twice is still one approval
  expect(await net()).toMatchObject({ A: 150, C: 0 });
  await act("C", { type: "answer", proposal: proposal.id, answer: "approve" });

  const after = await ledger();
  const fixed = after.book.open!.games[0]!;
  expect(await net()).toEqual({ A: 170, E: 10, D: -10, C: -20, B: -150 });
  expect([fixed.result, fixed.objections.some((o) => o.open), after.proposals]).toEqual([game.result, false, []]);
  await refused("C", { type: "answer", proposal: proposal.id, answer: "approve" }, "not_found");
});

it("drops a correction that is declined, withdrawn or a week old", async () => {
  const seq = (await ledger()).book.open!.games[1]!.seq;
  const swap = () => propose(seq, [row("D", 500, 510), row("E", 500, 490)]);
  const declined = swap();
  await act("D", declined); // D proposes, so D has agreed
  expect((await ledger()).proposals[0]!.approvals).toEqual(["D"]);
  await act("E", { type: "answer", proposal: declined.id, answer: "decline" });
  await refused("E", { type: "answer", proposal: declined.id, answer: "approve" }, "not_found");
  const withdrawn = swap();
  await act("D", withdrawn);
  await act("D", { type: "answer", proposal: withdrawn.id, answer: "withdraw" });
  const old = swap();
  await act("D", old);
  await env.DB.prepare("UPDATE proposals SET expires_at = 1 WHERE id = ?").bind(old.id).run();
  await refused("E", { type: "answer", proposal: old.id, answer: "approve" }, "not_found");
  expect((await ledger()).proposals).toEqual([]);
});

it("keeps the chain whole when many people write at once", async () => {
  await Promise.all(Array.from({ length: 12 }, (_, i) => act("ABCDEF"[i % 6]!, record([row("ABCDEF"[i % 6]!, 100, 100 + i), row("ABCDEF"[(i + 1) % 6]!, 100, 100 - i)]))));
  const { entries, book } = await ledger();
  expect(book.open!.games).toHaveLength(14);
  expect(await checkLedger(entries, null)).toEqual({ ok: true, count: entries.length });
});

it("closes a semester for good, and the next one starts at zero", async () => {
  await refused("C", { type: "closeSemester", name: "Term one" }, "not_admin");
  await refused("B", { type: "closeSemester", name: "term one" }, "wrong_name");
  const first = (await ledger()).book.open!;
  await act("B", { type: "closeSemester", name: "Term one" }); // the backup admin may
  await refused("A", record([row("A", 500, 600), row("B", 500, 400)]), "no_semester");
  await refused("A", { type: "object", result: first.games[0]!.seq, reason: "late" }, "semester_closed");
  await refused("A", propose(first.games[0]!.seq, [row("A", 500, 500), row("B", 1000, 1000), row("C", 500, 500)]), "semester_closed");
  await refused("A", { type: "startSemester", name: "TERM ONE" }, "name_taken");
  await act("A", { type: "startSemester", name: "Term two" });
  expect(await net()).toEqual({});
  await act("A", record([row("A", 500, 505), row("F", 500, 495)]));
  await act("A", { type: "closeSemester", name: "Term two" });
  const { book, entries } = await ledger();
  expect(book.semesters.map((s) => [s.name, s.games.length])).toEqual([["Term one", 14], ["Term two", 1]]);
  for (const s of book.semesters) expect(balances(s.games).reduce((sum, b) => sum + b.change, 0)).toBe(0);
  expect((await checkLedger(entries, null)).ok).toBe(true);
});

it("keeps a finished table until there is a semester to put it in", async () => {
  // As if the game had been running since before the ledger existed.
  await act("A", { type: "startSemester", name: "Term three" });
  let { game } = await call("D", "/games", { mode: "real-cards-one-phone", players: ["D", "E"], firstDealer: "D", buyIn: 500, blinds: { smallBlind: 10, bigBlind: 20, ante: 0 }, place: "", tournament: null, straddles: false, twice: false, voice: false });
  for (const command of [{ type: "deal" }, { type: "fold", player: "D" }] as TableCommand[]) {
    ({ game } = await call("D", `/games/${game.id}/commands`, { id: crypto.randomUUID(), turn: game.turn, command }));
  }
  await env.DB.prepare("UPDATE games SET ended_at = 1 WHERE id = ?").bind(game.id).run();
  await act("A", { type: "closeSemester", name: "Term three" });
  await env.DB.prepare("UPDATE games SET ended_at = NULL WHERE id = ?").bind(game.id).run();
  ({ game } = await call("D", `/games/${game.id}/commands`, { id: crypto.randomUUID(), turn: game.turn, command: { type: "end" } }));
  expect(game.state.phase).toBe("ended");
  const before = (await ledger()).entries.length;
  await act("A", { type: "startSemester", name: "Term four" });
  await call("E", "/games/current"); // the next look by anyone from the game
  const { entries, book } = await ledger();
  expect([entries.length, book.open!.games.map((g) => g.result.game)]).toEqual([before + 2, [game.id]]);
});

it("limits how many permanent entries one player can add in a day", async () => {
  const seq = (await ledger()).book.open!.games[0]!.seq;
  let refusals = 0;
  for (let i = 0; i < 16 && refusals === 0; i++) {
    const { status, error } = await act("E", { type: "object", result: seq, reason: "again" });
    if (status === 409) {
      expect(error).toBe("too_many");
      refusals++;
      break;
    }
    const objection = (await ledger()).book.open!.games[0]!.objections.at(-1)!;
    if ((await act("E", { type: "withdrawObjection", objection: objection.seq })).status === 409) refusals++;
  }
  expect(refusals).toBe(1);
  expect((await act("D", { type: "object", result: seq, reason: "me too" })).status).toBe(200); // others are not affected
});

it("shows no email address or Google account to anyone", async () => {
  expect(JSON.stringify(await call("F", "/ledger"))).not.toContain("@");
  expect((await call("nobody", "/ledger")).status).toBe(401);
});

it("the database itself refuses edits, and an edit forced past it is found", async () => {
  const change = () => env.DB.prepare("UPDATE ledger_entries SET body = replace(body, '\"stack\":670', '\"stack\":770') WHERE seq = (SELECT min(seq) FROM ledger_entries WHERE body LIKE '%\"stack\":670%')").run();
  await expect(change()).rejects.toThrow("never edited");
  await expect(env.DB.prepare("DELETE FROM ledger_entries WHERE seq = 3").run()).rejects.toThrow("never deleted");
  await env.DB.prepare("DROP TRIGGER ledger_no_edits").run(); // what a determined owner could do
  await change();
  const result = await checkLedger((await ledger()).entries, null);
  expect(result).toMatchObject({ ok: false, problem: "altered" });
});
