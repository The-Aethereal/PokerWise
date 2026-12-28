import type { Pot, Seat, Share } from "./types";

/**
 * Builds the main pot and side pots from what each player put in.
 * Folded players' chips stay in, but they cannot win.
 */
export function buildPots(seats: Seat[]): Pot[] {
  const live = seats.filter((s) => s.dealtIn && !s.folded);
  const levels = [...new Set(live.map((s) => s.inPot))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let below = 0;
  levels.forEach((level, i) => {
    const top = i === levels.length - 1 ? Infinity : level;
    const amount = seats.reduce((sum, s) => sum + Math.max(0, Math.min(s.inPot, top) - below), 0);
    if (amount > 0) pots.push({ amount, eligible: live.filter((s) => s.inPot >= level).map((s) => s.id), shares: null });
    below = level;
  });
  return pots;
}

/** Splits evenly. Odd chips go one at a time to the winners nearest the left of the button. */
export function split(amount: number, winners: string[], clockwiseFromButton: string[]): Share[] {
  const ordered = clockwiseFromButton.filter((id) => winners.includes(id));
  const each = Math.floor(amount / ordered.length);
  const odd = amount % ordered.length;
  return ordered.map((id, i) => ({ id, amount: each + (i < odd ? 1 : 0) }));
}
