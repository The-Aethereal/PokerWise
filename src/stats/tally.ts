/** Counts how people played, one finished hand at a time. */
import type { HandRecord } from "../shared/games";

export interface Tally {
  hands: number;
  /** Hands where they chose to put chips in before the flop, so not counting blinds. */
  joined: number;
  /** Hands where they raised before the flop. */
  raisedFirst: number;
  bets: number;
  calls: number;
  /** Pots won because everyone else folded to their bet. */
  steals: number;
  biggestWin: number;
  /** The furthest behind they were at the start of a hand. Zero or less. */
  lowest: number;
}

export type Tallies = Record<string, Tally>;

const fresh = (): Tally => ({ hands: 0, joined: 0, raisedFirst: 0, bets: 0, calls: 0, steals: 0, biggestWin: 0, lowest: 0 });

export function tallyHand(tallies: Tallies, hand: HandRecord): Tallies {
  const next: Tallies = structuredClone(tallies);
  const of = (id: string) => (next[id] ??= fresh());
  for (const seat of hand.seats) of(seat.id).lowest = Math.min(of(seat.id).lowest, seat.stack - seat.boughtIn);
  for (const id of hand.dealt) of(id).hands++;

  let preflop = true;
  const joined = new Set<string>();
  const raised = new Set<string>();
  const bettors = new Set<string>();
  const wins = new Map<string, number>();
  let folds = 0;
  for (const e of hand.events) {
    switch (e.type) {
      case "street":
        preflop = false;
        break;
      case "fold":
        folds++;
        break;
      case "call":
        of(e.player).calls++;
        if (preflop) joined.add(e.player);
        break;
      case "bet":
      case "raise":
        of(e.player).bets++;
        bettors.add(e.player);
        if (preflop) {
          joined.add(e.player);
          raised.add(e.player);
        }
        break;
      case "won":
        wins.set(e.player, (wins.get(e.player) ?? 0) + e.amount);
    }
  }
  for (const id of joined) of(id).joined++;
  for (const id of raised) of(id).raisedFirst++;
  for (const [id, amount] of wins) {
    of(id).biggestWin = Math.max(of(id).biggestWin, amount);
    if (folds === hand.dealt.length - 1 && bettors.has(id)) of(id).steals++;
  }
  return next;
}

export type AwardKind = "biggestPot" | "comeback" | "bluffer" | "caller" | "rock";
export interface Award {
  kind: AwardKind;
  player: string;
  amount: number;
}

/** Playful, never mean, and left out when the night was too short to mean anything. */
export function awardsFor(tallies: Tallies, nets: Record<string, number>, buyIn: number): Award[] {
  const players = Object.entries(tallies);
  const best = (kind: AwardKind, score: (t: Tally, id: string) => number, least: number): Award[] => {
    const ranked = players.map(([player, t]) => ({ kind, player, amount: score(t, player) })).sort((a, b) => b.amount - a.amount || (a.player < b.player ? -1 : 1));
    const [first, second] = ranked;
    // A tie means nobody stood out.
    return first && first.amount >= least && first.amount !== second?.amount ? [first] : [];
  };
  const enough = (t: Tally) => t.hands >= 10;
  const quiet = (t: Tally) => (enough(t) ? Math.round(100 * (1 - t.joined / t.hands)) : -1);
  return [
    ...best("biggestPot", (t) => t.biggestWin, 1),
    ...best("comeback", (t, id) => (nets[id] ?? 0) - t.lowest, buyIn),
    ...best("bluffer", (t) => t.steals, 3),
    ...best("caller", (t) => t.calls, 6),
    ...best("rock", quiet, 60),
  ];
}

export interface Style {
  hands: number;
  /** Percentages, or null before there is anything to divide by. */
  joined: number | null;
  raisedFirst: number | null;
  /** Bets and raises for every call. */
  aggression: number | null;
}

export function styleOf(tallies: Tally[]): Style {
  const sum = (key: keyof Tally) => tallies.reduce((n, t) => n + t[key], 0);
  const hands = sum("hands");
  const share = (n: number) => (hands > 0 ? Math.round((100 * n) / hands) : null);
  return { hands, joined: share(sum("joined")), raisedFirst: share(sum("raisedFirst")), aggression: sum("calls") > 0 ? Math.round((10 * sum("bets")) / sum("calls")) / 10 : null };
}
