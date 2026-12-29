/** Win chances for hands that lie face up. Works only from cards everyone can see. */
import { FULL_DECK, rankOf, suitOf } from "./cards";
import { evaluateRanks } from "./evaluator";

const EXACT_UP_TO = 3000; // two cards to come is at most 990 boards
const SAMPLES = 6000;

/** Each hand's share of the pot, from 0 to 1. A chop counts as an equal part. Cards nobody showed are not known to be gone. */
export function winChances(hands: string[][], board: string[]): number[] {
  const used = new Set([...hands.flat(), ...board]);
  const rest = FULL_DECK.filter((c) => !used.has(c)).map((c) => [rankOf(c), suitOf(c)] as const);
  const fixed = hands.map((hand) => ({ ranks: [...hand, ...board].map(rankOf), suits: [...hand, ...board].map(suitOf) }));
  const missing = 5 - board.length;
  const shares = hands.map(() => 0);
  let boards = 0;

  const score = (extra: number[]) => {
    boards++;
    let best = -1;
    let winners: number[] = [];
    fixed.forEach(({ ranks, suits }, i) => {
      const value = evaluateRanks([...ranks, ...extra.map((c) => rest[c]![0])], [...suits, ...extra.map((c) => rest[c]![1])]);
      if (value > best) [best, winners] = [value, [i]];
      else if (value === best) winners.push(i);
    });
    for (const i of winners) shares[i]! += 1 / winners.length;
  };

  let combinations = 1;
  for (let i = 0; i < missing; i++) combinations = (combinations * (rest.length - i)) / (i + 1);
  if (combinations <= EXACT_UP_TO) {
    const walk = (from: number, chosen: number[]) => {
      if (chosen.length === missing) return score(chosen);
      for (let i = from; i < rest.length; i++) walk(i + 1, [...chosen, i]);
    };
    walk(0, []);
  } else {
    for (let n = 0; n < SAMPLES; n++) {
      const chosen = new Set<number>();
      while (chosen.size < missing) chosen.add(Math.floor(Math.random() * rest.length));
      score([...chosen]);
    }
  }
  return shares.map((s) => s / boards);
}
