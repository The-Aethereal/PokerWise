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
} as const;
