import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { Me } from "../../shared/api";
import { loadCurrentGame } from "../api";
import { Seat } from "../art/Seat";
import { useText } from "../i18n";
import { useLedger, useWaiting } from "../ledger/store";
import { gameTitle } from "../ledger/titles";
import { JoinForm } from "./Join";
import { NoSemester } from "./Record";

type Current = { id: string; hand: number } | "none" | "loading" | "failed";

export function Play({ me }: { me: Me }) {
  const t = useText();
  const [current, setCurrent] = useState<Current>("loading");
  const load = () => {
    setCurrent("loading");
    loadCurrentGame().then(
      (game) => setCurrent(game ? { id: game.id, hand: game.state.handNumber } : "none"),
      () => setCurrent("failed"),
    );
  };
  useEffect(load, []);
  const running = typeof current === "object";
  const { data } = useLedger();
  const { approvals, objections } = useWaiting();
  const closed = data !== null && !data.book.open && !running;
  return (
    <>
      <h1>{t("play.title", { name: me.nickname ?? me.realName })}</h1>
      {approvals.length + objections.length > 0 && (
        <ul className="todo">
          {approvals.map(({ game, proposal }) => (
            <li key={proposal.id}>
              <Link href={`/ledger/game/${game.seq}`}>{t("play.todoApprove", { name: proposal.by.name })}</Link>
            </li>
          ))}
          {objections.map((game) => (
            <li key={game.seq}>
              <Link href={`/ledger/game/${game.seq}`}>{t("play.todoObjection", { title: gameTitle(t, game.result) })}</Link>
            </li>
          ))}
        </ul>
      )}
      <section className="table-panel play-panel" aria-busy={current === "loading"}>
        {current === "failed" ? (
          <>
            <h2>{t("error.loadTitle")}</h2>
            <p>{t("error.loadBody")}</p>
            <button className="button" type="button" onClick={load}>
              {t("error.retry")}
            </button>
          </>
        ) : (
          current !== "loading" &&
          (closed ? (
            <>
              <h2>{t("play.noSemester")}</h2>
              <NoSemester />
            </>
          ) : (
            <>
              <h2>{t(running ? "play.running" : "play.heading")}</h2>
              <p>{running ? t("play.runningBody", { hand: current.hand }) : t("play.body")}</p>
              <Link className="button" href={running ? `/game/${current.id}` : "/new"}>
                {t(running ? "play.open" : "play.start")}
              </Link>
            </>
          ))
        )}
        <Seat player={me} />
      </section>
      {!running && <JoinForm />}
      <Link className="text-link" href="/practice">
        {t("practice.start")}
      </Link>
      <Link className="text-link" href="/screen">
        {t("screen.use")}
      </Link>
      <Link className="text-link" href="/you">
        {t("play.action")}
      </Link>
    </>
  );
}
