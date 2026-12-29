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
