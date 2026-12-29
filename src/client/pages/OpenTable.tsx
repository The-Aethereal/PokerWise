import { useState } from "react";
import { useLocation } from "wouter";
import type { Me } from "../../shared/api";
import { startGame } from "../api";
import { ChipFields, FIRST_CHIPS, readChips } from "../game/ChipSettings";
import { problemText } from "../game/problems";
import { useText, type TextKey } from "../i18n";

/** Opens a table that the others join from their own phones. */
export function OpenTable({ me }: { me: Me }) {
  const t = useText();
  const [, go] = useLocation();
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
      const game = await startGame({ mode: "real-cards-own-phones", players: [me.id], firstDealer: me.id, place: draft.place, ...chips });
      go(`/game/${game.id}`, { replace: true });
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  }

  return (
    <>
      <h1>{t("mode.own-phones")}</h1>
      <p className="lead">{t("open.intro")}</p>
      <section className="setup-column open-table" aria-label={t("setup.chips")}>
        <ChipFields draft={draft} onChange={setDraft} />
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
