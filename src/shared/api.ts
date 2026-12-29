import type { Theme } from "./config";

export interface Me {
  id: string;
  realName: string;
  nickname: string | null;
  email: string;
  theme: Theme;
  language: string;
  shareStyle: boolean;
  avatar: number;
  cardBack: number;
  admin: "first" | "backup" | null;
}

export type MeResponse = { user: Me | null };

/** Sent to the browser as ?signin=<code>. The wording lives in the language files. */
export const SIGN_IN_PROBLEMS = ["not_iitr", "hd_mismatch", "unverified", "cancelled", "expired", "failed", "not_configured"] as const;
export type SignInProblem = (typeof SIGN_IN_PROBLEMS)[number];
