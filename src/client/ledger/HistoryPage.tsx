import { Link } from "wouter";
import type { Entry } from "../../ledger/types";
import { fingerprint } from "../../ledger/chain";
import { useText } from "../i18n";
import { WithLedger } from "./common";
import { Back } from "./People";
import { gameTitle, showMoment } from "./titles";

/** Every entry, including everything admins did. */
export function HistoryPage() {
  const t = useText();
  return (
    <WithLedger>
      {(data) => (
        <>
          <Back to="/ledger" />
          <h1>{t("ledger.history")}</h1>
          <p>{t("history.help")}</p>
          <ol className="history">
            {[...data.entries].reverse().map(({ entry, hash }) => {
              const game = entry.type === "result" ? entry.seq : entry.type === "objection" || entry.type === "correction" ? entry.result : null;
              return (
                <li key={entry.seq}>
                  <p>{describe(t, entry)}</p>
                  <p className="help">
                    {t("history.line", { number: entry.seq, name: entry.by.name, date: showMoment(entry.at) })} <code>{fingerprint(hash)}</code>
                  </p>
                  {game && (
                    <Link className="text-link" href={`/ledger/game/${game}`}>
                      {t("history.open")}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </WithLedger>
  );
}

function describe(t: ReturnType<typeof useText>, e: Entry): string {
  switch (e.type) {
    case "semester_started":
    case "semester_closed":
      return t(`history.${e.type}`, { name: e.name });
    case "backup_admin":
      return e.person ? t("history.backup_admin", { name: e.person.name }) : t("history.no_backup");
    case "result":
      return t("history.result", { title: gameTitle(t, e) });
    case "objection":
      return t("history.objection", { number: e.result, reason: e.reason });
    case "objection_withdrawn":
      return t("history.objection_withdrawn", { number: e.objection });
    case "correction":
      return t("history.correction", { number: e.result, reason: e.reason });
  }
}
