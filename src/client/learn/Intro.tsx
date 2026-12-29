import { useState } from "react";
import { Link } from "wouter";
import { REPOSITORY_URL } from "../../shared/config";
import { Scene } from "../art/Scenes";
import { useText } from "../i18n";
import { Wordmark } from "../Shell";

const KEY = "pokerwise.intro";
const PAGES = [
  { key: "what", scene: "together" },
  { key: "ledger", scene: "chips" },
  { key: "rebuy", scene: "rebuy" },
  { key: "open", scene: "open" },
  { key: "practice", scene: "cards" },
] as const;

export function introSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === "seen";
  } catch {
    return true; // without storage it would come back on every visit
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(KEY, "seen");
  } catch {
    // See above.
  }
}

/** Shown once, on the first visit from this browser. */
export function Intro({ onDone }: { onDone: () => void }) {
  const t = useText();
  const [page, setPage] = useState(0);
  const { key, scene } = PAGES[page]!;
  const last = page === PAGES.length - 1;
  const done = () => {
    markSeen();
    onDone();
  };
  return (
    <main className="intro">
      <Wordmark />
      <section className="table-panel" aria-live="polite">
        <Scene name={scene} />
        <h1>{t(`intro.${key}.title`)}</h1>
        <p>{t(`intro.${key}.text`)}</p>
        {key === "open" && (
          <a className="text-link" href={REPOSITORY_URL} target="_blank" rel="noreferrer">
            {t("you.source")}
          </a>
        )}
      </section>
      <p className="intro-dots" role="img" aria-label={t("intro.page", { page: page + 1, count: PAGES.length })}>
        {PAGES.map((p, i) => (
          <span key={p.key} className={i === page ? "now" : undefined} />
        ))}
      </p>
      <div className="actions two-equal">
        {last ? (
          <>
            <button className="button quiet" type="button" onClick={done}>
              {t("intro.skip")}
            </button>
            <Link className="button" href="/practice" onClick={done}>
              {t("practice.start")}
            </Link>
          </>
        ) : (
          <>
            <button className="button quiet" type="button" onClick={() => (page === 0 ? done() : setPage(page - 1))}>
              {t(page === 0 ? "intro.skip" : "back")}
            </button>
            <button className="button" type="button" onClick={() => setPage(page + 1)}>
              {t("intro.next")}
            </button>
          </>
        )}
      </div>
    </main>
  );
}
