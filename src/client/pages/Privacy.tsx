import { useEffect } from "react";
import { Link } from "wouter";
import { useText, type TextKey } from "../i18n";
import { BRAND, Wordmark } from "../Shell";

const SECTIONS: { title: TextKey; body: TextKey[] }[] = [
  { title: "privacy.stored.title", body: ["privacy.stored.google", "privacy.stored.choices", "privacy.stored.games", "privacy.stored.cards", "privacy.stored.stats", "privacy.stored.voice", "privacy.stored.times"] },
  { title: "privacy.seen.title", body: ["privacy.seen.players", "privacy.seen.email", "privacy.seen.companies"] },
  { title: "privacy.browser.title", body: ["privacy.browser.cookies"] },
  { title: "privacy.logs.title", body: ["privacy.logs.body"] },
  { title: "privacy.remove.title", body: ["privacy.remove.body"] },
];

/** Readable without signing in. Keep it true: update it whenever what we store or log changes. */
export function Privacy() {
  const t = useText();
  useEffect(() => {
    document.title = `${t("privacy.link")} · ${BRAND}`;
    window.scrollTo(0, 0);
  }, [t]);
  return (
    <main className="privacy">
      <Wordmark />
      <h1>{t("privacy.title")}</h1>
      <p className="lead">{t("privacy.intro")}</p>
      {SECTIONS.map(({ title, body }) => (
        <section key={title}>
          <h2>{t(title)}</h2>
          {body.map((key) => (
            <p key={key}>{t(key)}</p>
          ))}
        </section>
      ))}
      <Link className="button" href="/">
        {t("privacy.back")}
      </Link>
    </main>
  );
}
