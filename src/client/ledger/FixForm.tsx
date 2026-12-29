import { useRef, useState } from "react";
import { changesBetween, type Game } from "../../ledger/book";
import { REASON_MAX } from "../../shared/config";
import type { PlayerName } from "../../shared/games";
import { useText, type TextKey } from "../i18n";
import { Changes } from "./common";
import { AddPerson, difference, DifferenceLine, RowsEditor, toInput, type EditRow } from "./RowsEditor";
import { useLedger } from "./store";

/** Proposes new figures. Nothing changes until everyone whose balance would move agrees. */
export function FixForm({ game, names }: { game: Game; names: Record<string, PlayerName> }) {
  const t = useText();
  const { act } = useLedger();
  const [rows, setRows] = useState<EditRow[]>(() => game.players.map((p) => ({ id: p.id, name: p.name, bought: String(p.boughtIn), final: String(p.stack) })));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TextKey | null>(null);
  const id = useRef(crypto.randomUUID()); // the same for every try, so a resend is recognised
  const after = toInput(rows).map((r, i) => ({ ...r, name: rows[i]!.name }));
  const changes = changesBetween(game.players, after);

  async function send() {
    if (busy) return;
    if (difference(rows) !== 0) return setProblem("problem.not_zero");
    if (changes.length === 0) return setProblem("problem.no_change");
    if (!reason.trim()) return setProblem("fix.needReason");
    setBusy(true);
    setProblem(await act({ type: "propose", id: id.current, result: game.seq, reason, players: toInput(rows) }));
    setBusy(false);
  }

  return (
    <div className="stack-form">
      <p className="help">{t("fix.help")}</p>
      <RowsEditor rows={rows} onChange={setRows} removable={(who) => !game.players.some((p) => p.id === who)} />
      <AddPerson names={names} taken={rows.map((r) => r.id)} onAdd={(who) => setRows([...rows, { ...who, bought: "0", final: "0" }])} />
      <DifferenceLine rows={rows} />
      {changes.length > 0 && (
        <>
          <h3>{t("fix.whoAgrees")}</h3>
          <Changes changes={changes} before={game.players} after={after} />
        </>
      )}
      <label htmlFor="fix-reason">{t("fix.reason")}</label>
      <input id="fix-reason" value={reason} maxLength={REASON_MAX} autoComplete="off" onChange={(e) => setReason(e.target.value)} />
      <button className="button" type="button" aria-disabled={busy} onClick={send}>
        {t("fix.send")}
      </button>
      <p className="status problem" role="alert">
        {problem && t(problem)}
      </p>
    </div>
  );
}
