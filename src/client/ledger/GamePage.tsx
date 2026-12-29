import { useState } from "react";
import { Link } from "wouter";
import type { Game } from "../../ledger/book";
import { fingerprint } from "../../ledger/chain";
import type { Proposal } from "../../ledger/types";
import { REASON_MAX } from "../../shared/config";
import type { LedgerAction } from "../../shared/ledger-api";
import { useText, type TextKey } from "../i18n";
import { Night } from "./Night";
import { Changes, NetTable, semesterOf, Who, WithLedger } from "./common";
import { FixForm } from "./FixForm";
import { Back, Missing } from "./People";
import { ShareImage } from "./ShareImage";
import { useLedger, type LedgerData } from "./store";
import { gameTitle, showMoment } from "./titles";

export function GamePage({ seq }: { seq: number }) {
  return (
    <WithLedger>
      {(data) => {
        const game = data.book.semesters.flatMap((s) => s.games).find((g) => g.seq === seq);
        return game ? <Loaded key={game.latest} data={data} game={game} /> : <Missing />;
      }}
    </WithLedger>
  );
}

function Loaded({ data, game }: { data: LedgerData; game: Game }) {
  const t = useText();
  const { me } = useLedger();
  const [open, setOpen] = useState<"object" | "fix" | null>(null);
  const semester = semesterOf(data, game);
  const { result } = game;
  const wasIn = [...game.players, ...result.players].some((p) => p.id === me.id);
  const mayAct = wasIn && semester.closedAt === null;
  const proposal = data.proposals.find((p) => p.result === game.seq);
  // The newest one that came to nothing, unless a correction has been agreed since.
  const lapsed = data.lapsed.filter((p) => p.result === game.seq && p.at > (game.corrections.at(-1)?.at ?? 0)).sort((a, b) => b.at - a.at)[0];
  const objections = game.objections.filter((o) => o.open);
  const answered = game.objections.filter((o) => !o.open);
  const mine = objections.some((o) => o.by.id === me.id);
  return (
    <>
      <Back to={`/ledger/games?s=${semester.seq}`} />
      <h1>{gameTitle(t, result)}</h1>
      <p className="help">
        {t(`game.mode.${result.mode}`, { name: result.host.name, hands: result.hands ?? 0 })} {result.tournament && t("game.tournament")} {semester.name}
      </p>
      {objections.length > 0 && (
        <section className="notice" aria-labelledby="objections">
          <h2 id="objections">{t("game.objected")}</h2>
          {objections.map((o) => (
            <div key={o.seq} className="objection">
              <p>
                <Who person={o.by} /> <q>{o.reason}</q>
              </p>
              {o.by.id === me.id && semester.closedAt === null && <ActButton action={{ type: "withdrawObjection", objection: o.seq }} text="object.withdraw" />}
            </div>
          ))}
          <p className="help">{t("object.next")}</p>
        </section>
      )}
      {proposal && <Waiting proposal={proposal} game={game} />}
      {!proposal && lapsed && (
        <p className="help">{t(`lapsed.${lapsed.outcome}`, { name: lapsed.by.name, reason: lapsed.reason, who: lapsed.declinedBy?.name ?? "" })}</p>
      )}
      <section className="ledger-section" aria-label={t("results.title")}>
        <NetTable players={game.players} />
        <p className="help">
          {t("game.entry", { number: game.latest })} <code>{fingerprint(data.entries[game.latest - 1]!.hash)}</code>
        </p>
      </section>
      <Night game={result.game} data={data} />
      {wasIn && result.mode !== "ledger-only" && (
        <Link className="button quiet" href={`/ledger/replay/${game.seq}/${result.game}`}>
          {t("replay.open")}
        </Link>
      )}
      <ShareImage game={game} semester={semester.name} hash={data.entries[game.latest - 1]!.hash} />
      {mayAct && (
        <section className="ledger-section">
          <h2>{t("game.wrong")}</h2>
          <p>{t("game.wrongBody")}</p>
          <div className="button-row">
            {!mine && (
              <button className="button quiet" type="button" aria-expanded={open === "object"} onClick={() => setOpen(open === "object" ? null : "object")}>
                {t("object.open")}
              </button>
            )}
            {!proposal && (
              <button className="button quiet" type="button" aria-expanded={open === "fix"} onClick={() => setOpen(open === "fix" ? null : "fix")}>
                {t("fix.open")}
              </button>
            )}
          </div>
          {open === "object" && !mine && <ObjectForm result={game.seq} />}
          {open === "fix" && !proposal && <FixForm game={game} names={data.names} />}
        </section>
      )}
      {(game.corrections.length > 0 || answered.length > 0) && (
        <section className="ledger-section">
          <h2>{t("game.past")}</h2>
          {answered.map((o) => (
            <p key={o.seq}>{t("game.pastObjection", { number: o.seq, name: o.by.name, reason: o.reason })}</p>
          ))}
          {game.corrections.map((c, i) => (
            <div key={c.seq} className="correction">
              <p>{t("game.pastCorrection", { number: c.seq, name: c.by.name, date: showMoment(c.at), reason: c.reason })}</p>
              <Changes changes={c.changes} before={game.corrections[i - 1]?.players ?? result.players} after={c.players} />
            </div>
          ))}
          {game.corrections.length > 0 && (
            <details>
              <summary>{t("game.original", { number: result.seq })}</summary>
              <NetTable players={result.players} />
            </details>
          )}
        </section>
      )}
    </>
  );
}

function Waiting({ proposal, game }: { proposal: Proposal; game: Game }) {
  const t = useText();
  const { me } = useLedger();
  const asked = proposal.changes.some((c) => c.id === me.id) && !proposal.approvals.includes(me.id);
  return (
    <section className="notice calm" aria-labelledby="proposal">
      <h2 id="proposal">{t("fix.waiting")}</h2>
      <p>{t("fix.waitingBody", { name: proposal.by.name, reason: proposal.reason, date: showMoment(proposal.expiresAt) })}</p>
      <Changes changes={proposal.changes} before={game.players} after={proposal.players} approvals={proposal.approvals} />
      <div className="button-row">
        {asked && <ActButton action={{ type: "answer", proposal: proposal.id, answer: "approve" }} text="fix.approve" strong />}
        {asked && <ActButton action={{ type: "answer", proposal: proposal.id, answer: "decline" }} text="fix.decline" />}
        {proposal.by.id === me.id && <ActButton action={{ type: "answer", proposal: proposal.id, answer: "withdraw" }} text="fix.withdraw" />}
      </div>
    </section>
  );
}

function ActButton({ action, text, strong }: { action: LedgerAction; text: TextKey; strong?: boolean }) {
  const t = useText();
  const { act } = useLedger();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TextKey | null>(null);
  async function go() {
    if (busy) return;
    setBusy(true);
    setProblem(await act(action));
    setBusy(false);
  }
  return (
    <>
      <button className={strong ? "button" : "button quiet"} type="button" aria-disabled={busy} onClick={go}>
        {t(text)}
      </button>
      {problem && (
        <p className="status problem" role="alert">
          {t(problem)}
        </p>
      )}
    </>
  );
}

function ObjectForm({ result }: { result: number }) {
  const t = useText();
  const { act } = useLedger();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TextKey | null>(null);
  return (
    <form
      className="stack-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!reason.trim()) return setProblem("object.needReason");
        setBusy(true);
        setProblem(await act({ type: "object", result, reason }));
        setBusy(false);
      }}
    >
      <label htmlFor="reason">{t("object.reason")}</label>
      <input id="reason" value={reason} maxLength={REASON_MAX} autoComplete="off" onChange={(e) => setReason(e.target.value)} />
      <p className="help">{t("object.help")}</p>
      <button className="button" type="submit" aria-disabled={busy}>
        {t("object.send")}
      </button>
      <p className="status problem" role="alert">
        {problem && t(problem)}
      </p>
    </form>
  );
}
