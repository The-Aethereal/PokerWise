export const REPOSITORY_URL = "https://github.com/The-Aethereal/PokerWise";

export const THEMES = ["emerald", "velvet", "ocean", "ember", "neon"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "velvet";

export const DEFAULT_LANGUAGE = "en";
export const NICKNAME_MAX = 20;
