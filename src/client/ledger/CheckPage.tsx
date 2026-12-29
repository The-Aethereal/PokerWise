import { useState } from "react";
import { fingerprint, FINGERPRINT_LENGTH } from "../../ledger/chain";
import type { CheckResult } from "../../ledger/chain";
import { useText } from "../i18n";
import { NumberField } from "../NumberField";
import { WithLedger } from "./common";
import { Back } from "./People";
import { useLedger, type LedgerData } from "./store";
import { showMoment } from "./titles";

export function CheckPage() {
  const t = useText();
  const { reload, checked } = useLedger();
  const [unreachable, setUnreachable] = useState(false);
  return (
    <WithLedger>
      {(data) => (
        <>
          <Back to="/ledger" />
          <h1>{t("ledger.check")}</h1>
          {checked?.result.ok && (
            <section className="notice good" role="status">
              <Verdict check={checked.result} />
              <p className="help">{t("check.when", { time: showMoment(checked.at) })}</p>
            </section>
          )}
          <button className="button" type="button" onClick={() => void reload().then((done) => setUnreachable(!done))}>
            {t("check.again")}
          </button>
          <p className="status problem" role="alert">
            {unreachable && t("check.unreachable")}
          </p>
          <section className="ledger-section">
            <h2>{t("check.howTitle")}</h2>
            <p>{t("check.how1")}</p>
            <p>{t("check.how2")}</p>
          </section>
          <Compare data={data} />
        </>
      )}
    </WithLedger>
  );
}

export function Verdict({ check }: { check: CheckResult }) {
  const t = useText();
  if (check.ok) {
    return (
      <>
        <h2>{t("check.good")}</h2>
        <p>{t("check.goodBody", { count: check.count })}</p>
      </>
    );
  }
  return (
    <>
      <h2>{t("check.bad")}</h2>
      <p>{t(`check.${check.problem}`, { number: check.seq })}</p>
    </>
  );
}

/** Compares a code from a shared image, which nobody can change afterwards, with the ledger. */
function Compare({ data }: { data: LedgerData }) {
  const t = useText();
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const typed = code.toLowerCase().replace(/[^0-9a-f]/g, "");
  const row = data.entries[Number(number) - 1];
  const ready = number !== "" && typed.length === FINGERPRINT_LENGTH;
  const same = row !== undefined && fingerprint(row.hash) === typed;
  return (
    <section className="ledger-section">
      <h2>{t("compare.title")}</h2>
      <p>{t("compare.body")}</p>
      <div className="number-grid">
        <NumberField label={t("compare.number")} value={number} onChange={setNumber} />
        <div className="number-field">
          <label htmlFor="code">{t("compare.code")}</label>
          <input id="code" value={code} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setCode(e.target.value)} />
        </div>
      </div>
      <p className={ready && !same ? "status problem" : "status"} role="status">
        {ready ? t(same ? "compare.same" : "compare.different") : null}
      </p>
    </section>
  );
}

/** Shown on every page when something is wrong. */
export function LedgerAlarm() {
  const { checked } = useLedger();
  if (!checked || checked.result.ok) return null;
  return (
    <div className="notice alarm" role="alert">
      <Verdict check={checked.result} />
    </div>
  );
}
