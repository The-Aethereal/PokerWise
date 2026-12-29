/** The questions that choose a mode (brief, section 3). Answers live in the address, so Back works. */
export type Mode = "online" | "table-screen" | "one-phone" | "own-phones" | "ledger-only";
export type Question = "place" | "have" | "screen" | "phones";

export interface Answers {
  place?: "together" | "apart";
  have?: "cards" | "chips" | "both" | "neither";
  screen?: "yes" | "no";
  phones?: "one" | "own";
}

/** Where each mode begins. */
export const READY_MODES: Record<Mode, string> = { "one-phone": "/new/setup", "own-phones": "/new/table?mode=real-cards-own-phones", online: "/new/table?mode=online", "table-screen": "/new/table?mode=table-screen", "ledger-only": "/new/record" };

export function nextStep({ place, have, screen, phones }: Answers): { ask: Question } | { mode: Mode } {
  if (!place) return { ask: "place" };
  if (place === "apart") return { mode: "online" };
  if (!have) return { ask: "have" };
  if (have === "both") return { mode: "ledger-only" };
  if (have === "cards") {
    if (!phones) return { ask: "phones" };
    return { mode: phones === "one" ? "one-phone" : "own-phones" };
  }
  if (!screen) return { ask: "screen" };
  return { mode: screen === "yes" ? "table-screen" : "online" };
}

export function readAnswers(search: string): Answers {
  const params = new URLSearchParams(search);
  const one = <T extends string>(name: string, allowed: readonly T[]) => allowed.find((v) => v === params.get(name));
  const found = {
    place: one("place", ["together", "apart"] as const),
    have: one("have", ["cards", "chips", "both", "neither"] as const),
    screen: one("screen", ["yes", "no"] as const),
    phones: one("phones", ["one", "own"] as const),
  };
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v)) as Answers;
}
