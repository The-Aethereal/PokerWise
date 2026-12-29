import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { PLACE_MAX } from "../../shared/config";
import { useText, type TextKey } from "../i18n";
import { AddPerson, difference, DifferenceLine, RowsEditor, toInput, type EditRow } from "../ledger/RowsEditor";
import { WithLedger } from "../ledger/common";
import { useLedger, type LedgerData } from "../ledger/store";
import { NumberField } from "../NumberField";

interface Draft {
  /** Chosen once per game, so saving twice records it once. */
  game: string;
  buyIn: string;
  place: string;
  rows: EditRow[];
}

const KEY = "pokerwise.record";

function savedDraft(): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(KEY) ?? "null") as Draft | null;
    return draft && typeof draft.game === "string" && Array.isArray(draft.rows) ? draft : null;
  } catch {
    return null;
  }
}

function saveDraft(draft: Draft | null): void {
  try {
    if (draft) localStorage.setItem(KEY, JSON.stringify(draft));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked. The form still works while the page stays open.
  }
}

export function Record() {
  return <WithLedger>{(data) => <Loaded data={data} />}</WithLedger>;
}

function Loaded({ data }: { data: LedgerData }) {
  const t = useText();
  const { me, act } = useLedger();
  const [, go] = useLocation();
  const [draft, setDraft] = useState<Draft>(
    () => savedDraft() ?? { game: crypto.randomUUID(), buyIn: "500", place: "", rows: [{ id: me.id, name: me.realName, bought: "500", final: "" }] },
  );
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<TextKey | null>(null);
  useEffect(() => saveDraft(saved ? null : draft), [draft, saved]);

  const recorded = data.book.open?.games.find((g) => g.result.game === draft.game);
  useEffect(() => {
    if (saved && recorded) go(`/ledger/game/${recorded.seq}`, { replace: true });
  }, [saved, recorded, go]);

  if (!data.book.open) {
    return (
      <>
        <h1>{t("mode.ledger-only")}</h1>
        <NoSemester />
      </>
    );
  }
  const { rows } = draft;

  async function save() {
    if (busy) return;
    if (rows.length < 2) return setProblem("problem.need_two_players");
    if (rows.some((r) => r.final === "")) return setProblem("record.needFinal");
    if (rows.some((r) => Number(r.bought) === 0)) return setProblem("record.needBought");
    if (difference(rows) !== 0) return setProblem("problem.not_zero");
    setBusy(true);
    const result = await act({ type: "record", game: draft.game, place: draft.place, players: toInput(rows) });
    setProblem(result);
    setSaved(result === null);
    setBusy(false);
  }

  return (
    <>
      <h1>{t("mode.ledger-only")}</h1>
      <p className="lead">{t("record.intro")}</p>
      <div className="record">
        <div className="number-grid">
          <NumberField label={t("setup.buyIn")} value={draft.buyIn} onChange={(buyIn) => setDraft({ ...draft, buyIn })} help={t("record.buyInHelp")} />
          <div className="number-field">
            <label htmlFor="place">{t("setup.place")}</label>
            <input id="place" value={draft.place} maxLength={PLACE_MAX} autoComplete="off" onChange={(e) => setDraft({ ...draft, place: e.target.value })} />
          </div>
        </div>
        <RowsEditor rows={rows} rebuy={Number(draft.buyIn) || 0} onChange={(next) => setDraft({ ...draft, rows: next })} removable={(id) => id !== me.id} />
        <AddPerson names={data.names} taken={rows.map((r) => r.id)} onAdd={(who) => setDraft({ ...draft, rows: [...rows, { ...who, bought: draft.buyIn || "0", final: "" }] })} />
        {rows.length > 1 && rows.every((r) => r.final !== "") ? <DifferenceLine rows={rows} /> : <p className="help">{t("record.later")}</p>}
        <button className="button wide" type="button" aria-disabled={busy} onClick={save}>
          {t("record.save")}
        </button>
        <p className="status problem" role="alert">
          {problem && t(problem)}
        </p>
      </div>
    </>
  );
}

export function NoSemester() {
  const t = useText();
  const { me } = useLedger();
  return (
    <>
      <p>{t(me.admin ? "semester.noneAdmin" : "semester.none")}</p>
      {me.admin && (
        <Link className="button" href="/ledger/admin">
          {t("ledger.admin")}
        </Link>
      )}
    </>
  );
}
