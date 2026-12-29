import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import type { Me } from "../../shared/api";
import { startGame } from "../api";
import { ChipFields, FIRST_CHIPS, readChips } from "../game/ChipSettings";
import { problemText } from "../game/problems";
import { useText, type TextKey } from "../i18n";

const MODES = [
  { mode: "real-cards-own-phones", title: "mode.own-phones", intro: "open.intro" },
  { mode: "online", title: "mode.online", intro: "open.online" },
  { mode: "table-screen", title: "mode.table-screen", intro: "open.screen" },
] as const;

/** Opens a table that the others join from their own phones. */
export function OpenTable({ me }: { me: Me }) {
  const t = useText();
  const [, go] = useLocation();
  const asked = new URLSearchParams(useSearch());
  const mode = MODES.find((m) => m.mode === asked.get("mode")) ?? MODES[0];
  const voice = mode.mode === "online" && asked.get("voice") !== "off";
  const [draft, setDraft] = useState(FIRST_CHIPS);
  const [problem, setProblem] = useState<TextKey | null>(null);
  const [busy, setBusy] = useState(false);

  async function open() {
    if (busy) return;
    const chips = readChips(draft);
    if (typeof chips === "string") return setProblem(chips);
    setBusy(true);
    setProblem(null);
    try {
      const game = await startGame({ mode: mode.mode, players: [me.id], firstDealer: me.id, voice, ...chips });
      go(`/game/${game.id}`, { replace: true });
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  }

  return (
    <>
      <h1>{t(mode.title)}</h1>
      <p className="lead">{t(mode.intro)}</p>
      <section className="setup-column open-table" aria-label={t("setup.chips")}>
        <ChipFields draft={draft} onChange={setDraft} asksTwice={mode.mode !== "real-cards-own-phones"} />
        <button className="button wide" type="button" aria-disabled={busy} onClick={open}>
          {t(busy ? "setup.starting" : "open.now")}
        </button>
        <p className="status problem" role="alert">
          {problem && t(problem)}
        </p>
      </section>
    </>
  );
}
