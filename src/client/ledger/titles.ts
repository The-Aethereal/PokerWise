import type { EntryOf } from "../../ledger/types";
import { showDate, type translate } from "../i18n";

type T = typeof translate;

const day: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
const time: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export const showMoment = (at: number) => showDate(at, { ...day, year: "numeric", ...time });

/** "Mon 28 Dec, 9:40 pm, 6 players", with the place when there is one. */
export function gameTitle(t: T, { startedAt, players, place }: Pick<EntryOf<"result">, "startedAt" | "players" | "place">): string {
  const title = t("game.title", { date: showDate(startedAt, day), time: showDate(startedAt, time), count: players.length });
  return place ? t("game.titlePlace", { title, place }) : title;
}
