import type { Blinds, Seat } from "./types";

/** How the prize is shared, best place first, in hundredths. */
export function sharesFor(players: number): number[] {
  if (players <= 4) return [100];
  if (players <= 6) return [70, 30];
  return [50, 30, 20];
}

/** Whole chips for each place. Whatever rounding leaves over goes to first place. */
export function prizesFor(players: number, total: number): number[] {
  const prizes = sharesFor(players).map((share) => Math.floor((total * share) / 100));
  prizes[0]! += total - prizes.reduce((a, b) => a + b, 0);
  return prizes;
}

const STEPS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128];

/** Blinds for a level, counted from 0. The last step repeats. */
export function blindsAt(start: Blinds, level: number): Blinds {
  const times = STEPS[Math.min(level, STEPS.length - 1)]!;
  const grow = (n: number) => Math.round(n * times);
  return { smallBlind: grow(start.smallBlind), bigBlind: Math.max(grow(start.bigBlind), grow(start.smallBlind)), ante: grow(start.ante) };
}

export interface Bust {
  id: string;
  /** Chips at the start of the hand they went out in. More chips means a better place. */
  had: number;
  hand: number;
}

/**
 * Everyone from first to last. People still in rank by chips. People who went out rank by when, and
 * within one hand by the chips they started it with. Equal ones share a place.
 */
export function ranking(seats: Seat[], busts: Bust[]): string[][] {
  const out = new Map(busts.map((b) => [b.id, b]));
  const groups = new Map<string, { key: [number, number, number]; ids: string[] }>();
  for (const { id, stack } of seats) {
    const bust = out.get(id);
    const key: [number, number, number] = bust ? [0, bust.hand, bust.had] : [1, 0, stack];
    const name = key.join();
    groups.set(name, { key, ids: [...(groups.get(name)?.ids ?? []), id] });
  }
  return [...groups.values()].sort((a, b) => b.key[0] - a.key[0] || b.key[1] - a.key[1] || b.key[2] - a.key[2]).map((g) => g.ids);
}

/** What each player gets. People sharing a place share its prizes; an odd chip goes to the first seat. */
export function payOut(ranked: string[][], prizes: number[]): Record<string, number> {
  const result: Record<string, number> = {};
  let place = 0;
  for (const ids of ranked) {
    const pool = ids.reduce((sum, _, i) => sum + (prizes[place + i] ?? 0), 0);
    ids.forEach((id, i) => (result[id] = Math.floor(pool / ids.length) + (i < pool % ids.length ? 1 : 0)));
    place += ids.length;
  }
  return result;
}
