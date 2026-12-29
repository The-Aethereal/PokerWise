/** Reads entries into semesters, games and balances. Nothing here is ever stored. */
import type { Change, Entry, EntryOf, Person, Row } from "./types";

export interface Objection {
  seq: number;
  at: number;
  by: Person;
  reason: string;
  open: boolean;
}

export interface Game {
  /** Entry number of the result. */
  seq: number;
  result: EntryOf<"result">;
  corrections: EntryOf<"correction">[];
  /** The figures after any corrections. */
  players: Row[];
  /** Result plus corrections, per player. Adds up to zero. */
  nets: Change[];
  objections: Objection[];
  /** The newest result or correction entry, whose hash stands for the current figures. */
  latest: number;
}

export interface Semester {
  seq: number;
  name: string;
  startedAt: number;
  closedAt: number | null;
  games: Game[];
}

export interface Book {
  semesters: Semester[];
  open: Semester | null;
  backupAdmin: Person | null;
}

export function readBook(entries: Entry[]): Book {
  const semesters: Semester[] = [];
  const games = new Map<number, Game>();
  let backupAdmin: Person | null = null;
  for (const e of entries) {
    switch (e.type) {
      case "semester_started":
        semesters.push({ seq: e.seq, name: e.name, startedAt: e.at, closedAt: null, games: [] });
        break;
      case "semester_closed":
        semesters.find((s) => s.seq === e.semester)!.closedAt = e.at;
        break;
      case "backup_admin":
        backupAdmin = e.person;
        break;
      case "result": {
        const nets = e.players.map(({ id, name, stack, boughtIn }) => ({ id, name, change: stack - boughtIn }));
        const game: Game = { seq: e.seq, result: e, corrections: [], players: e.players, nets, objections: [], latest: e.seq };
        games.set(e.seq, game);
        semesters.find((s) => s.seq === e.semester)!.games.push(game);
        break;
      }
      case "correction": {
        const game = games.get(e.result)!;
        game.corrections.push(e);
        game.players = e.players;
        game.nets = addUp([game.nets, e.changes]);
        game.latest = e.seq;
        // Agreeing to new figures answers your own objection, but nobody else's.
        for (const o of game.objections) if (e.approvedBy.some((p) => p.id === o.by.id)) o.open = false;
        break;
      }
      case "objection":
        games.get(e.result)!.objections.push({ seq: e.seq, at: e.at, by: e.by, reason: e.reason, open: true });
        break;
      case "objection_withdrawn":
        for (const g of games.values()) for (const o of g.objections) if (o.seq === e.objection) o.open = false;
    }
  }
  return { semesters, open: semesters.find((s) => s.closedAt === null) ?? null, backupAdmin };
}

/** Everyone's balance, best first. */
export function balances(games: Game[]): Change[] {
  return addUp(games.map((g) => g.nets)).sort((a, b) => b.change - a.change || byId(a, b));
}

export interface Debt {
  from: Person;
  to: Person;
  amount: number;
}

/** Matches the biggest debtor with the biggest creditor until everyone is at zero. */
export function simplified(nets: Change[]): Debt[] {
  const left = nets.map((n) => ({ ...n }));
  const debts: Debt[] = [];
  for (;;) {
    const order = left.filter((n) => n.change !== 0).sort((a, b) => a.change - b.change || byId(a, b));
    const from = order[0];
    if (!from) return debts;
    const most = order.at(-1)!.change;
    const to = order.find((n) => n.change === most)!; // the smallest id among equals
    const amount = Math.min(-from.change, to.change);
    if (amount <= 0) throw new Error("balances do not add up to zero");
    from.change += amount;
    to.change -= amount;
    debts.push({ from: person(from), to: person(to), amount });
  }
}

/** Works out each game on its own, adds up per pair, then cancels debts that point both ways. */
export function detailed(games: Game[]): Debt[] {
  const pairs = new Map<string, Debt>();
  for (const { from, to, amount } of games.flatMap((g) => simplified(g.nets))) {
    const forward = byId(from, to) < 0;
    const [a, b] = forward ? [from, to] : [to, from];
    const key = JSON.stringify([a.id, b.id]);
    const pair = pairs.get(key) ?? { from: a, to: b, amount: 0 };
    pairs.set(key, { from: a, to: b, amount: pair.amount + (forward ? amount : -amount) });
  }
  return [...pairs.values()]
    .filter((d) => d.amount !== 0)
    .map((d) => (d.amount > 0 ? d : { from: d.to, to: d.from, amount: -d.amount }))
    .sort((a, b) => b.amount - a.amount || byId(a.from, b.from) || byId(a.to, b.to));
}

/** Everyone whose figures differ, with the effect on their balance. All of them have to agree. */
export function changesBetween(before: Row[], after: Row[]): Change[] {
  return after.flatMap(({ id, name, boughtIn, stack }) => {
    const old = before.find((r) => r.id === id) ?? { boughtIn: 0, stack: 0 };
    return old.boughtIn === boughtIn && old.stack === stack ? [] : [{ id, name, change: stack - boughtIn - (old.stack - old.boughtIn) }];
  });
}

function addUp(lists: Change[][]): Change[] {
  const sums = new Map<string, Change>();
  for (const { id, name, change } of lists.flat()) sums.set(id, { id, name, change: (sums.get(id)?.change ?? 0) + change });
  return [...sums.values()];
}

const person = ({ id, name }: Person): Person => ({ id, name });
const byId = (a: Person, b: Person) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
