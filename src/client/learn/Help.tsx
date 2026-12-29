import { useState } from "react";
import { Link } from "wouter";
import { Face } from "../art/Cards";
import { useText, type TextKey } from "../i18n";
import { Sheet } from "../Sheet";
import { Rich, TERMS } from "./Terms";

const RANKINGS = [
  ["royal", "Ah Kh Qh Jh Th"],
  ["straightFlush", "9s 8s 7s 6s 5s"],
  ["quads", "Qs Qh Qd Qc 4h"],
  ["fullHouse", "Ks Kh Kd 7c 7s"],
  ["flush", "Ad Jd 8d 5d 2d"],
  ["straight", "8c 7d 6s 5h 4c"],
  ["trips", "9h 9d 9c Ks 3d"],
  ["twoPair", "Js Jd 5h 5c Ah"],
  ["pair", "Ts Th Kd 6c 2s"],
  ["high", "As Jc 8d 6h 3s"],
] as const;

const RULES = ["goal", "deal", "blinds", "turn", "raise", "streets", "allin", "sidepots", "showdown", "odd", "rebuy", "sit", "headsup", "extras", "tournament", "burn"] as const;
const TABS = ["rankings", "rules", "words"] as const;
export type HelpTab = (typeof TABS)[number];

export function HelpTabs({ start = "rankings" }: { start?: HelpTab }) {
  const t = useText();
  const [tab, setTab] = useState<HelpTab>(start);
  return (
    <div className="help-tabs">
      <div className="switch" role="group" aria-label={t("help.title")}>
        {TABS.map((x) => (
          <button key={x} type="button" aria-pressed={tab === x} onClick={() => setTab(x)}>
            {t(`help.${x}`)}
          </button>
        ))}
      </div>
      {tab === "rankings" ? <Rankings /> : tab === "rules" ? <Rules /> : <Glossary />}
    </div>
  );
}

function Rankings() {
  const t = useText();
  return (
    <>
      <p className="help">{t("help.rankingsIntro")}</p>
      <ol className="rankings">
        {RANKINGS.map(([kind, cards]) => (
          <li key={kind}>
            <span className="ranking-cards">
              {cards.split(" ").map((c) => (
                <Face key={c} card={c} />
              ))}
            </span>
            <strong>{t(`ranking.${kind}.name`)}</strong>
            <span className="help">{t(`ranking.${kind}.text`)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Rules() {
  const t = useText();
  return (
    <div className="rules">
      {RULES.map((rule) => (
        <section key={rule}>
          <h3>{t(`rule.${rule}.title`)}</h3>
          <p>
            <Rich text={t(`rule.${rule}.text`)} />
          </p>
        </section>
      ))}
    </div>
  );
}

function Glossary() {
  const t = useText();
  return (
    <dl className="glossary">
      {TERMS.map((term) => (
        <div key={term}>
          <dt>{t(`term.${term}.name` as TextKey)}</dt>
          <dd>{t(`term.${term}.text` as TextKey)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function HelpSheet({ onClose }: { onClose: () => void }) {
  const t = useText();
  return (
    <Sheet title={t("help.title")} onClose={onClose}>
      <HelpTabs />
    </Sheet>
  );
}

export function HelpPage() {
  const t = useText();
  return (
    <>
      <h1>{t("help.title")}</h1>
      <div className="button-row">
        <Link className="button" href="/practice">
          {t("practice.start")}
        </Link>
        <Link className="button quiet" href="/fair">
          {t("fairPage.link")}
        </Link>
      </div>
      <HelpTabs />
    </>
  );
}
