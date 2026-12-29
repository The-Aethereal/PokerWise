/** What the server publishes about how a hand was dealt. Nothing here says where a hidden card is. */

/** One card with everything needed to prove it was sealed before the hand. */
export interface SeenCard {
  /** How many cards were dealt before it. */
  dealt: number;
  card: string;
  salt: string;
  /** Neighbouring hashes, from the card up to the published root. */
  proof: string[];
}

export interface FairRecord {
  handId: string;
  /** Published before any phone chooses its number. */
  roots: { A: string; B: string };
  /** Players in the order cards are dealt, starting on the button's left. */
  order: string[];
  /** Hashes the phones sent first, by player, then the numbers behind them. */
  commits: Record<string, string>;
  values: Record<string, string>;
  /** The deck that was not used, opened completely. */
  unused: { cards: string[]; salts: string[] };
}
