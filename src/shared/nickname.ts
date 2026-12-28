import { NICKNAME_MAX } from "./config";

export type NicknameResult = { ok: true; value: string | null } | { ok: false; problem: "too_long" | "bad_characters" };

// Control, bidirectional and invisible characters could make one player's name look like another's.
// The zero-width joiners stay, because several Indian scripts need them.
const FORBIDDEN = /[\p{Cc}\p{Cs}\p{Co}\p{Cn}]|(?![\u200c\u200d])\p{Cf}/u;
const VISIBLE = /[\p{L}\p{N}\p{S}\p{P}]/u;

export function cleanNickname(input: string): NicknameResult {
  if (FORBIDDEN.test(input)) return { ok: false, problem: "bad_characters" };
  const value = input.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (value === "") return { ok: true, value: null };
  if (!VISIBLE.test(value)) return { ok: false, problem: "bad_characters" };
  // The code-unit limit stops a single "character" made of hundreds of combining marks.
  const length = [...new Intl.Segmenter().segment(value)].length;
  if (length > NICKNAME_MAX || value.length > NICKNAME_MAX * 5) return { ok: false, problem: "too_long" };
  return { ok: true, value };
}
