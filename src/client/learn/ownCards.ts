/**
 * A player's own hidden cards, for looking back at a hand later. The server deletes them when the hand
 * ends, so the only copy is on the player's own device.
 */
import type { SeenCard } from "../../cards/fair";

const KEY = "pokerwise.own-cards";
const GAMES_KEPT = 30;
type Kept = { game: string; hands: Record<number, string[]> }[];

function read(): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Kept;
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

export function keepOwnCards(game: string, hand: number, cards: SeenCard[]): void {
  const kept = read();
  let entry = kept.find((k) => k.game === game);
  if (!entry) kept.push((entry = { game, hands: {} }));
  if (entry.hands[hand]) return;
  entry.hands[hand] = cards.map((c) => c.card);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept.slice(-GAMES_KEPT)));
  } catch {
    // Storage is full or blocked. Only the replay of one's own cards is lost.
  }
}

export function ownCards(game: string, hand: number): SeenCard[] | null {
  const cards = read().find((k) => k.game === game)?.hands[hand];
  return cards?.map((card, dealt) => ({ card, dealt, salt: "", proof: [] })) ?? null;
}
