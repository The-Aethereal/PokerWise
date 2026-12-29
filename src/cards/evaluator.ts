/** Finds the best five-card hand among five, six or seven cards. */
import { rankOf, suitOf } from "./cards";

export const HANDS = ["high", "pair", "twoPair", "trips", "straight", "flush", "fullHouse", "quads", "straightFlush"] as const;
export type HandKind = (typeof HANDS)[number];

/**
 * A number that is higher for a better hand and equal for a tie: the kind of hand, then five ranks in
 * order of importance, four bits each.
 */
export function evaluate(cards: readonly string[]): number {
  const ranks: number[] = [];
  const suits: number[] = [];
  for (const card of cards) {
    ranks.push(rankOf(card));
    suits.push(suitOf(card));
  }
  return evaluateRanks(ranks, suits);
}

export function evaluateRanks(ranks: readonly number[], suits: readonly number[]): number {
  const counts = new Uint8Array(15);
  const suitCounts = [0, 0, 0, 0];
  const suitMasks = [0, 0, 0, 0];
  let mask = 0;
  for (let i = 0; i < ranks.length; i++) {
    const rank = ranks[i]!;
    const suit = suits[i]!;
    counts[rank]!++;
    suitCounts[suit]!++;
    suitMasks[suit]! |= 1 << rank;
    mask |= 1 << rank;
  }

  const flush = suitCounts.findIndex((n) => n >= 5);
  if (flush >= 0) {
    const top = straightTop(suitMasks[flush]!);
    if (top) return pack(8, [top]);
  }

  // Ranks sorted by how often they appear, then by height.
  let quads = 0;
  const trips: number[] = [];
  const pairs: number[] = [];
  const singles: number[] = [];
  for (let rank = 14; rank >= 2; rank--) {
    const n = counts[rank]!;
    if (n === 4) quads = quads || rank;
    else if (n === 3) trips.push(rank);
    else if (n === 2) pairs.push(rank);
    else if (n === 1) singles.push(rank);
  }
  if (quads) return pack(7, [quads, Math.max(trips[0] ?? 0, pairs[0] ?? 0, singles[0] ?? 0)]);
  if (trips.length > 0 && trips.length + pairs.length > 1) return pack(6, [trips[0]!, Math.max(trips[1] ?? 0, pairs[0] ?? 0)]);
  if (flush >= 0) return pack(5, highest(suitMasks[flush]!, 5));
  const top = straightTop(mask);
  if (top) return pack(4, [top]);
  if (trips.length > 0) return pack(3, [trips[0]!, ...singles.slice(0, 2)]);
  if (pairs.length > 1) return pack(2, [pairs[0]!, pairs[1]!, Math.max(pairs[2] ?? 0, singles[0] ?? 0)]);
  if (pairs.length === 1) return pack(1, [pairs[0]!, ...singles.slice(0, 3)]);
  return pack(0, singles.slice(0, 5));
}

/** The highest card of a straight, or 0. The ace also counts below the two. */
function straightTop(mask: number): number {
  const withLowAce = mask & (1 << 14) ? mask | 2 : mask;
  for (let top = 14; top >= 5; top--) {
    const five = 0b11111 << (top - 4);
    if ((withLowAce & five) === five) return top;
  }
  return 0;
}

function highest(mask: number, n: number): number[] {
  const found: number[] = [];
  for (let rank = 14; rank >= 2 && found.length < n; rank--) if (mask & (1 << rank)) found.push(rank);
  return found;
}

function pack(kind: number, ranks: number[]): number {
  let score = kind;
  for (let i = 0; i < 5; i++) score = score * 16 + (ranks[i] ?? 0);
  return score;
}

/** The hand in words: its kind and the ranks that name it, such as a full house of 13 over 4. */
export function describeHand(cards: readonly string[]): { kind: HandKind; ranks: number[] } {
  const score = evaluate(cards);
  const kind = HANDS[Math.floor(score / 16 ** 5)]!;
  const digits = [4, 3, 2, 1, 0].map((i) => Math.floor(score / 16 ** i) % 16);
  const naming = kind === "twoPair" || kind === "fullHouse" ? 2 : 1;
  return { kind, ranks: digits.slice(0, naming) };
}

/** Two cards have no hand yet, except a pair. */
export function describeHole(cards: readonly string[]): { kind: "pair" | "high"; ranks: number[] } {
  const [a, b] = cards.map(rankOf).sort((x, y) => y - x) as [number, number];
  return a === b ? { kind: "pair", ranks: [a] } : { kind: "high", ranks: [a] };
}
