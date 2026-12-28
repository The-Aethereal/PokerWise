import { ApiError } from "../api";
import type { TextKey } from "../i18n";
import english from "../languages/en.json";

/** Turns a refusal into words. Codes without their own wording get a general message. */
export function problemText(error: unknown): TextKey {
  if (!(error instanceof ApiError)) return "error.offline";
  const key = `problem.${error.code}`;
  return key in english ? (key as TextKey) : "error.general";
}

