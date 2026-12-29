import { useState } from "react";
import { Link, Redirect, useLocation, useSearch } from "wouter";
import { useLedger } from "../ledger/store";
import { NoSemester } from "./Record";
import { Scene } from "../art/Scenes";
import { useText, type TextKey } from "../i18n";
import { nextStep, READY_MODES, readAnswers, type Answers } from "../modes";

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
  const { data } = useLedger();
  const link = (more: object) => `/new?${new URLSearchParams({ ...answers, ...more } as Record<string, string>)}`;

  if (data && !data.book.open) {
    return (
      <>
        <h1>{t("play.noSemester")}</h1>
        <NoSemester />
      </>
    );
  }
  if ("mode" in step) {
    // In one room, voice chat would only echo.
    const start = READY_MODES[step.mode] + (step.mode === "online" && answers.place === "together" ? "&voice=off" : "");
    if (answers.have !== "chips") return <Redirect to={start} replace />;
    return (
      <>
        <h1>{t(`mode.${step.mode}`)}</h1>
        <Scene name="chips" />
        <p>{t("new.chipsCounted")}</p>
        <Link className="button" href={start}>
          {t("new.continue")}
        </Link>
      </>
    );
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
