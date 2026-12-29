/** Cards are written as rank and suit, such as "As", "Td" or "7h". */
export const RANKS = "23456789TJQKA";
export const SUITS = "shdc"; // spades, hearts, diamonds, clubs

export const FULL_DECK: readonly string[] = [...SUITS].flatMap((suit) => [...RANKS].map((rank) => rank + suit));

export const isCard = (card: string) => FULL_DECK.includes(card);
export const rankOf = (card: string) => RANKS.indexOf(card[0]!) + 2; // 2 to 14
export const suitOf = (card: string) => SUITS.indexOf(card[1]!);
