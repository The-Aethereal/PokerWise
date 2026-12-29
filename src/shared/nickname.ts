import { NICKNAME_MAX } from "./config";

export type TextResult = { ok: true; value: string } | { ok: false; problem: "too_long" | "bad_characters" };
export type NicknameResult = { ok: true; value: string | null } | Extract<TextResult, { ok: false }>;

// Control, bidirectional and invisible characters could make one player's name look like another's.
// The zero-width joiners stay, because several Indian scripts need them.
const FORBIDDEN = /[\p{Cc}\p{Cs}\p{Co}\p{Cn}]|(?![\u200c\u200d])\p{Cf}/u;
const VISIBLE = /[\p{L}\p{N}\p{S}\p{P}]/u;

/** One line of text typed by a player. An empty result means nothing was typed. */
export function cleanText(input: string, max: number): TextResult {
  if (FORBIDDEN.test(input)) return { ok: false, problem: "bad_characters" };
  const value = input.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (value === "") return { ok: true, value };
  if (!VISIBLE.test(value)) return { ok: false, problem: "bad_characters" };
  // The code-unit limit stops a single "character" made of hundreds of combining marks.
  const length = [...new Intl.Segmenter().segment(value)].length;
  if (length > max || value.length > max * 5) return { ok: false, problem: "too_long" };
  return { ok: true, value };
}

export function cleanNickname(input: string): NicknameResult {
  const cleaned = cleanText(input, NICKNAME_MAX);
  return cleaned.ok ? { ok: true, value: cleaned.value || null } : cleaned;
}
