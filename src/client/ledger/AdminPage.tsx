import { useState } from "react";
import { SEMESTER_NAME_MAX } from "../../shared/config";
import type { LedgerAction } from "../../shared/ledger-api";
import { useText, type TextKey } from "../i18n";
import { Who, WithLedger } from "./common";
import { Back, Missing } from "./People";
import { useLedger, type LedgerData } from "./store";
import { gameTitle, showMoment } from "./titles";

export function AdminPage() {
  const { me } = useLedger();
  return me.admin ? <WithLedger>{(data) => <Loaded data={data} />}</WithLedger> : <Missing />;
}

function Loaded({ data }: { data: LedgerData }) {
  const t = useText();
  const { me } = useLedger();
  return (
    <>
      <Back to="/ledger" />
      <h1>{t("ledger.admin")}</h1>
      <p>{t("admin.limits")}</p>
      {data.book.open ? <Close data={data} name={data.book.open.name} /> : <Start />}
      <Backup data={data} first={me.admin === "first"} />
    </>
  );
}

function useAct() {
  const { act } = useLedger();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TextKey | null>(null);
  const run = async (action: LedgerAction): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    const result = await act(action);
    setProblem(result);
    setBusy(false);
    return result === null;
  };
  return { busy, problem, run };
}

function Start() {
  const t = useText();
  const { busy, problem, run } = useAct();
  const [name, setName] = useState("");
  return (
    <form
      className="stack-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run({ type: "startSemester", name });
      }}
    >
      <h2>{t("admin.start")}</h2>
      <p>{t("admin.startBody")}</p>
      <label htmlFor="semester">{t("admin.name")}</label>
      <input id="semester" placeholder={t("admin.nameExample")} value={name} maxLength={SEMESTER_NAME_MAX} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <p className="help">{t("admin.nameHelp")}</p>
      <button className="button" type="submit" aria-disabled={busy}>
        {t("admin.startNow")}
      </button>
      <p className="status problem" role="alert">
        {problem && t(problem)}
      </p>
    </form>
  );
}

function Close({ data, name }: { data: LedgerData; name: string }) {
  const t = useText();
  const { busy, problem, run } = useAct();
  const [typed, setTyped] = useState("");
  const blocked = data.live.length > 0 || data.proposals.length > 0;
  const objected = data.book.open!.games.filter((g) => g.objections.some((o) => o.open)).length;
  const ready = !blocked && typed.trim() === name;
  return (
    <form
      className="stack-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void run({ type: "closeSemester", name: typed });
      }}
    >
      <h2>{t("admin.close", { name })}</h2>
      <p>{t("admin.closeBody")}</p>
      {blocked && (
        <div className="notice calm">
          <h3>{t("admin.blocked")}</h3>
          <ul>
            {data.live.map((g) => (
              <li key={g.host.id}>{t("admin.live", { name: g.host.name, date: showMoment(g.startedAt) })}</li>
            ))}
            {data.proposals.map((p) => (
              <li key={p.id}>{t("admin.pending", { title: gameTitle(t, data.book.open!.games.find((g) => g.seq === p.result)!.result) })}</li>
            ))}
          </ul>
        </div>
      )}
      {objected > 0 && <p className="status problem">{t("admin.objections", { count: objected })}</p>}
      <label htmlFor="confirm">{t("admin.type", { name })}</label>
      <input id="confirm" value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
      <button className="button" type="submit" aria-disabled={!ready || busy}>
        {t("admin.closeNow")}
      </button>
      <p className="status problem" role="alert">
        {problem && t(problem)}
      </p>
    </form>
  );
}

function Backup({ data, first }: { data: LedgerData; first: boolean }) {
  const t = useText();
  const { me } = useLedger();
  const { busy, problem, run } = useAct();
  const [who, setWho] = useState("");
  const now = data.book.backupAdmin;
  const others = Object.entries(data.names)
    .filter(([id]) => id !== me.id && id !== now?.id)
    .sort(([, a], [, b]) => a.realName.localeCompare(b.realName));
  return (
    <section className="stack-form">
      <h2>{t("admin.backup")}</h2>
      <p>{now ? <Who person={now} /> : t("admin.noBackup")}</p>
      <p className="help">{t("admin.backupHelp")}</p>
      {first && (
        <>
          <label htmlFor="backup">{t("admin.choose")}</label>
          <select id="backup" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">{t("players.choose")}</option>
            {others.map(([id, n]) => (
              <option key={id} value={id}>
                {n.realName}
              </option>
            ))}
          </select>
          <div className="button-row">
            <button className="button" type="button" aria-disabled={!who || busy} onClick={async () => who && (await run({ type: "appointBackup", player: who })) && setWho("")}>
              {t("admin.appoint")}
            </button>
            {now && (
              <button className="button quiet" type="button" aria-disabled={busy} onClick={() => run({ type: "appointBackup", player: null })}>
                {t("admin.removeBackup")}
              </button>
            )}
          </div>
          <p className="status problem" role="alert">
            {problem && t(problem)}
          </p>
        </>
      )}
    </section>
  );
}
