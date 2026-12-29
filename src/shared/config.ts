export const REPOSITORY_URL = "https://github.com/The-Aethereal/PokerWise";

export const THEMES = ["emerald", "velvet", "ocean", "ember", "neon"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "velvet";

export const DEFAULT_LANGUAGE = "en";
export const NICKNAME_MAX = 20;

export const MAX_LEDGER_PLAYERS = 20;
export const SEMESTER_NAME_MAX = 40;
export const PLACE_MAX = 40;
export const REASON_MAX = 200;
export const PROPOSAL_DAYS = 7;
/** Entries and proposals one player may add in 24 hours. They can never be removed, so nobody may flood the ledger. */
export const LEDGER_DAILY_LIMIT = 30;

export const CHAT_MAX = 200;
const SECOND = 1000;
/** Waiting times at a live table, in milliseconds (brief, section 5). */
export const WAIT = {
  /** Someone without a connection, on their turn. */
  gone: 20 * SECOND,
  goneHeadsUp: 30 * SECOND,
  /** Someone connected who does nothing. */
  nudge: 60 * SECOND,
  idle: 120 * SECOND,
  vote: 30 * SECOND,
  host: 120 * SECOND,
  /** A phone says hello this often. Without a word for `silence`, it counts as gone. */
  ping: 8 * SECOND,
  silence: 20 * SECOND,
  /** Time a phone has to answer while a hand is dealt. */
  seal: 5 * SECOND,
  /** Between board cards when nobody can bet any more. */
  runOut: 2500,
  /** To answer whether to run it twice, while the board waits. */
  twice: 10 * SECOND,
  /** How long the cards that would have come can still be asked for. */
  rabbit: 120 * SECOND,
} as const;

export const TABLE_MODES = ["real-cards-one-phone", "real-cards-own-phones", "online", "table-screen"] as const;
export type TableMode = (typeof TABLE_MODES)[number];
/** Modes where the app deals, so it knows the cards. */
export const dealsCards = (mode: TableMode) => mode === "online" || mode === "table-screen";

export const AVATARS = 13; // 0 is the player's initial
export const CARD_BACKS = 5;
export const THROWS = ["tomato", "paper", "flower", "snowball", "heart"] as const;
export type Throw = (typeof THROWS)[number];
