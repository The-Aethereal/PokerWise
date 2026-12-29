import { useEffect, useState } from "react";
import type { GameSummary } from "../../shared/games";
import type { Award } from "../../stats/tally";
import { loadSummary } from "../api";
import { chips, useText } from "../i18n";
import type { LedgerData } from "./store";

const cache = new Map<string, Promise<GameSummary>>();

/** Awards and the biggest pot of one night. Null until they are here, and for games without hands. */
export function useSummary(game: string): GameSummary | null {
  const [summary, setSummary] = useState<GameSummary | null>(null);
  useEffect(() => {
    let current = true;
    const asked = cache.get(game) ?? loadSummary(game);
    cache.set(game, asked);
    asked.then(
      (s) => current && s.hands > 0 && setSummary(s),
      () => cache.delete(game),
    );
    return () => {
      current = false;
    };
  }, [game]);
  return summary;
}

export function awardLine(t: ReturnType<typeof useText>, award: Award, name: string): { title: string; line: string } {
  return { title: t(`award.${award.kind}.title`), line: t(`award.${award.kind}.line`, { name, amount: award.amount }) };
}

export function Night({ game, data }: { game: string; data: Pick<LedgerData, "names"> }) {
  const t = useText();
  const summary = useSummary(game);
  if (!summary) return null;
  return (
    <section className="ledger-section" aria-label={t("night.title")}>
      <dl className="stat-row">
        <div>
          <dt>{t("night.hands")}</dt>
          <dd>{chips(summary.hands)}</dd>
        </div>
        {summary.biggestPot > 0 && (
          <div>
            <dt>{t("stats.biggestPot")}</dt>
            <dd>{chips(summary.biggestPot)}</dd>
          </div>
        )}
      </dl>
      {summary.awards.length > 0 && (
        <ul className="awards">
          {summary.awards.map((a) => {
            const { title, line } = awardLine(t, a, data.names[a.player]?.realName ?? "");
            return (
              <li key={a.kind}>
                <strong>{title}</strong>
                <span>{line}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
