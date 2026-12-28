import { useState } from "react";
import { Link, Redirect, useLocation, useSearch } from "wouter";
import { Scene } from "../art/Scenes";
import { useText, type TextKey } from "../i18n";
import { nextStep, READY_MODES, readAnswers, type Answers, type Mode } from "../modes";

type SceneName = Parameters<typeof Scene>[0]["name"];

const CHOICES: Record<"place" | "screen" | "phones", { value: string; text: TextKey; help: TextKey; scene: SceneName }[]> = {
  place: [
    { value: "together", text: "new.together", help: "new.togetherHelp", scene: "together" },
    { value: "apart", text: "new.apart", help: "new.apartHelp", scene: "apart" },
  ],
  screen: [
    { value: "yes", text: "new.screenYes", help: "new.screenYesHelp", scene: "laptop" },
    { value: "no", text: "new.screenNo", help: "new.screenNoHelp", scene: "ownPhones" },
  ],
  phones: [
    { value: "one", text: "new.phonesOne", help: "new.phonesOneHelp", scene: "onePhone" },
    { value: "own", text: "new.phonesOwn", help: "new.phonesOwnHelp", scene: "ownPhones" },
  ],
};

export function NewGame() {
  const t = useText();
  const answers = readAnswers(useSearch());
  const step = nextStep(answers);
  const link = (more: object) => `/new?${new URLSearchParams({ ...answers, ...more } as Record<string, string>)}`;

  if ("mode" in step) {
    return READY_MODES.includes(step.mode) ? <Redirect to="/new/setup" replace /> : <NotYet mode={step.mode} answers={answers} />;
  }
  if (step.ask === "have") return <WhatDoYouHave link={link} />;
  return (
    <>
      <h1>{t(`new.ask.${step.ask}`)}</h1>
      <div className="choices">
        {CHOICES[step.ask].map(({ value, text, help, scene }) => (
          <Link key={value} className="choice" href={link({ [step.ask]: value })}>
            <Scene name={scene} />
            <span className="choice-text">{t(text)}</span>
            <span className="help">{t(help)}</span>
          </Link>
        ))}
      </div>
    </>
  );
}

function WhatDoYouHave({ link }: { link: (more: Answers) => string }) {
  const t = useText();
  const [, go] = useLocation();
  const [cards, setCards] = useState(false);
  const [chips, setChips] = useState(false);
  const have = cards && chips ? "both" : cards ? "cards" : chips ? "chips" : "neither";
  const toggles = [
    { text: "new.cards", scene: "cards", on: cards, set: setCards },
    { text: "new.chips", scene: "chips", on: chips, set: setChips },
  ] as const;
  return (
    <>
      <h1>{t("new.ask.have")}</h1>
      <p className="help">{t("new.haveHelp")}</p>
      <div className="choices">
        {toggles.map(({ text, scene, on, set }) => (
          <button key={text} type="button" className="choice" aria-pressed={on} onClick={() => set(!on)}>
            <Scene name={scene} />
            <span className="choice-text">{t(text)}</span>
          </button>
        ))}
      </div>
      <button className="button" type="button" onClick={() => go(link({ have }))}>
        {t(have === "neither" ? "new.neither" : "new.continue")}
      </button>
    </>
  );
}

const MODE_SCENES: Record<Mode, SceneName> = { online: "apart", "table-screen": "laptop", "one-phone": "onePhone", "own-phones": "ownPhones", "ledger-only": "chips" };

function NotYet({ mode, answers }: { mode: Mode; answers: Answers }) {
  const t = useText();
  return (
    <>
      <h1>{t(`mode.${mode}`)}</h1>
      <section className="table-panel">
        <Scene name={MODE_SCENES[mode]} />
        <p>{t(`mode.${mode}.what`)}</p>
        {answers.have === "chips" && <p>{t("new.chipsCounted")}</p>}
        <h2>{t("new.notYet")}</h2>
        <p>{t(answers.have === "cards" || answers.have === "both" ? "new.useOnePhone" : "new.findCards")}</p>
        <Link className="button" href="/new/setup">
          {t("new.playOnePhone")}
        </Link>
      </section>
      <Link className="text-link" href="/new">
        {t("new.again")}
      </Link>
    </>
  );
}
