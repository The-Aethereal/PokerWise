import { describe, expect, it } from "vitest";
import { balances, changesBetween, detailed, readBook, simplified, type Debt } from "../../src/ledger/book";
import { canonicalJSON, checkLedger, FIRST_PREVIOUS_HASH, hashEntry } from "../../src/ledger/chain";
import { toCSV } from "../../src/ledger/csv";
import type { Change, Entry, EntryBody, Stored } from "../../src/ledger/types";

const by = { id: "h", name: "Host" };
const person = (id: string) => ({ id, name: id.toUpperCase() });
const nets = (o: Record<string, number>): Change[] => Object.entries(o).map(([id, change]) => ({ ...person(id), change }));
const show = (debts: Debt[]) => debts.map((d) => `${d.from.id}>${d.to.id} ${d.amount}`);
const rowsFor = (o: Record<string, number>) => Object.entries(o).map(([id, net]) => ({ ...person(id), boughtIn: 500, stack: 500 + net }));
const result = (o: Record<string, number>, semester = 1): EntryBody => ({ type: "result", semester, game: crypto.randomUUID(), mode: "ledger-only", startedAt: 0, place: null, hands: null, host: by, players: rowsFor(o) });

async function chain(bodies: EntryBody[]): Promise<Stored[]> {
  const out: Stored[] = [];
  for (const [i, body] of bodies.entries()) {
    const entry = { seq: i + 1, at: i, by, ...body } as Entry;
    out.push({ entry, hash: await hashEntry(out.at(-1)?.hash ?? FIRST_PREVIOUS_HASH, entry) });
  }
  return out;
}
const START: EntryBody = { type: "semester_started", name: "Test term" };

describe("who owes whom", () => {
  it("matches the biggest debtor with the biggest creditor", () => {
    expect(show(simplified(nets({ a: -300, b: -100, c: 250, d: 150 })))).toEqual(["a>c 250", "b>d 100", "a>d 50"]);
  });

  it("breaks ties by id, whatever the order it is given", () => {
    const expected = ["a>c 100", "b>d 100"];
    expect(show(simplified(nets({ a: -100, b: -100, c: 100, d: 100 })))).toEqual(expected);
    expect(show(simplified(nets({ d: 100, b: -100, c: 100, a: -100 })))).toEqual(expected);
  });

  it("detailed view adds up per pair and cancels opposite debts", async () => {
    const book = readBook((await chain([START, result({ a: -100, b: 100 }), result({ a: 160, b: -160 }), result({ b: -30, c: 30 })])).map((s) => s.entry));
    expect(show(detailed(book.open!.games))).toEqual(["b>a 60", "b>c 30"]);
    expect(show(simplified(balances(book.open!.games)))).toEqual(["b>a 60", "b>c 30"]);
  });

  it("gives everyone the same net balance in both views, in 500 random semesters", async () => {
    let seed = 7;
    const int = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let run = 0; run < 500; run++) {
      const bodies: EntryBody[] = [START];
      for (let g = 0; g < 1 + int(8); g++) {
        const ids = "abcdefgh".split("").filter(() => int(3) > 0);
        if (ids.length < 2) continue;
        const net: Record<string, number> = Object.fromEntries(ids.map((id) => [id, int(400) - 200]));
        net[ids[0]!]! -= Object.values(net).reduce((a, b) => a + b, 0);
        bodies.push(result(net));
      }
      const { games } = readBook(bodies.map((b, i) => ({ seq: i + 1, at: 0, by, ...b }) as Entry)).open!;
      const real = balances(games);
      expect(real.reduce((sum, b) => sum + b.change, 0)).toBe(0);
      for (const debts of [simplified(real), detailed(games)]) {
        for (const b of real) {
          const seen = debts.reduce((sum, d) => sum + (d.to.id === b.id ? d.amount : 0) - (d.from.id === b.id ? d.amount : 0), 0);
          expect(seen).toBe(b.change);
        }
        expect(debts.every((d) => d.amount > 0 && Number.isSafeInteger(d.amount) && d.from.id !== d.to.id)).toBe(true);
      }
    }
  });
});

describe("reading the ledger", () => {
  const correct = (o: Record<string, number>, before: Record<string, number>, of = 2): EntryBody => ({ type: "correction", result: of, proposal: "p", reason: "typo", approvedBy: [by], players: rowsFor(o), changes: changesBetween(rowsFor(before), rowsFor(o)) });

  it("a correction answers only the objections of those who agreed to it", async () => {
    const stored = await chain([START, result({ a: -100, b: 100 }), { type: "objection", result: 2, reason: "wrong" }]);
    const entries = stored.map((s) => s.entry);
    const agreed = { seq: 4, at: 4, by, ...correct({ a: -50, b: 50 }, { a: -100, b: 100 }) } as Extract<Entry, { type: "correction" }>;
    const open = (approvedBy: { id: string; name: string }[]) => readBook([...entries, { ...agreed, approvedBy }]).open!.games[0]!.objections[0]!.open;
    expect([open([person("a")]), open([person("a"), by])]).toEqual([true, false]);
  });

  it("lists everyone whose figures change, even when their balance does not", () => {
    const old = rowsFor({ a: 10, b: -10, c: 0 });
    const next = [old[0]!, old[1]!, { ...old[2]!, boughtIn: 9000, stack: 9000 }, { ...person("f"), boughtIn: 700, stack: 700 }];
    expect(changesBetween(old, next).map((c) => [c.id, c.change])).toEqual([["c", 0], ["f", 0]]);
    expect(changesBetween(old, old)).toEqual([]);
  });

  it("applies corrections as new entries, and closes earlier objections", async () => {
    const stored = await chain([START, result({ a: -100, b: 100 }), { type: "objection", result: 2, reason: "wrong" }, correct({ a: -50, b: 20, c: 30 }, { a: -100, b: 100 }), { type: "objection", result: 2, reason: "still wrong" }]);
    const game = readBook(stored.map((s) => s.entry)).open!.games[0]!;
    expect(Object.fromEntries(game.nets.map((n) => [n.id, n.change]))).toEqual({ a: -50, b: 20, c: 30 });
    expect(game.nets.map((n) => n.change)).toEqual(game.players.map((p) => p.stack - p.boughtIn));
    expect(game.result.players[0]!.stack).toBe(400); // the original entry is untouched
    expect(game.objections.map((o) => o.open)).toEqual([false, true]);
    expect(game.latest).toBe(4);
    expect((await checkLedger(stored, null)).ok).toBe(true);
  });

  it("starts every semester at zero and keeps the old one", async () => {
    const stored = await chain([START, result({ a: -100, b: 100 }), { type: "semester_closed", semester: 1, name: "Test term" }, { type: "semester_started", name: "Next term" }, result({ a: 5, b: -5 }, 4)]);
    const book = readBook(stored.map((s) => s.entry));
    expect(book.semesters.map((s) => [s.name, s.closedAt !== null, balances(s.games)[0]!.change])).toEqual([["Test term", true, 100], ["Next term", false, 5]]);
    expect(book.open!.name).toBe("Next term");
  });
});

describe("the chain", () => {
  const sample = () => chain([START, result({ a: -100, b: 100 }), { type: "objection", result: 2, reason: "x" }, result({ a: 20, b: -20 })]);

  it("matches a hash worked out by hand", async () => {
    // printf '%064d{"a":[1,"x"],"b":null}' 0 | sha256sum
    expect(canonicalJSON({ b: null, a: [1, "x"] })).toBe('{"a":[1,"x"],"b":null}');
    expect(await hashEntry(FIRST_PREVIOUS_HASH, { b: null, a: [1, "x"] })).toBe("78e5364603d034be1ba47a5cdd0630dacb0ee637ba81ca04b34120eea1d36eb9");
  });

  it("notices any change to any field of any entry", async () => {
    const good = await sample();
    expect(await checkLedger(good, null)).toEqual({ ok: true, count: 4 });
    const paths: [number, (string | number)[]][] = [];
    const walk = (i: number, value: unknown, path: (string | number)[]) => {
      if (value !== null && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(i, v, [...path, k]);
      else paths.push([i, path]);
    };
    good.forEach((s, i) => walk(i, s.entry, []));
    expect(paths.length).toBeGreaterThan(40);
    for (const [i, path] of paths) {
      const bad = JSON.parse(JSON.stringify(good)) as Stored[]; // no shared objects
      let target = bad[i]!.entry as unknown as Record<string, unknown>;
      for (const key of path.slice(0, -1)) target = target[key] as Record<string, unknown>;
      const last = path.at(-1)!;
      target[last] = typeof target[last] === "number" ? (target[last] as number) + 1 : `${target[last]}!`;
      expect(await checkLedger(bad, null), path.join(".")).toEqual({ ok: false, problem: "altered", seq: i + 1 });
    }
  });

  it("reports entries that are not even shaped like entries, instead of failing", async () => {
    const good = await sample();
    for (const entry of [null, {}, { ...good[1]!.entry, players: undefined }]) {
      const hash = await hashEntry(good[0]!.hash, entry); // even with a matching hash
      const bad = [good[0]!, { entry, hash } as unknown as Stored];
      expect(await checkLedger(bad, null)).toMatchObject({ ok: false, seq: 2 });
    }
  });

  it("notices removed, repeated and swapped entries", async () => {
    const [a, b, c, d] = (await sample()) as [Stored, Stored, Stored, Stored];
    for (const bad of [[b, c, d], [a, c, d], [a, a, b, c, d], [a, c, b, d]]) expect((await checkLedger(bad, null)).ok).toBe(false);
    expect((await checkLedger([a, b, c], { seq: 4, hash: d.hash })).ok).toBe(false); // the end was cut off
  });

  it("notices a chain rebuilt from scratch, because the browser remembers the old one", async () => {
    const seen = (await sample()).at(-1)!;
    const rebuilt = await chain([START, result({ a: 900, b: -900 }), { type: "objection", result: 2, reason: "x" }, result({ a: 20, b: -20 }), result({ a: 1, b: -1 })]);
    expect((await checkLedger(rebuilt, null)).ok).toBe(true);
    expect(await checkLedger(rebuilt, { seq: 4, hash: seen.hash })).toEqual({ ok: false, problem: "rewritten", seq: 4 });
  });

  it("notices an entry that does not add up to zero, even with a correct hash", async () => {
    expect(await checkLedger(await chain([START, result({ a: 5 })]), null)).toEqual({ ok: false, problem: "unbalanced", seq: 2 });
  });
});

it("CSV keeps commas and quotes in place and disarms formulas", () => {
  expect(toCSV([["=1+1", 'A "B", C', -5], ["-x", "ok", 0]])).toBe(`'=1+1,"A ""B"", C",-5\r\n'-x,ok,0\r\n`);
});
