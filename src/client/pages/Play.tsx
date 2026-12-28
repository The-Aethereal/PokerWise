import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { Me } from "../../shared/api";
import { loadCurrentGame } from "../api";
import { Seat } from "../art/Seat";
import { useText } from "../i18n";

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
  return (
    <>
      <h1>{t("play.title", { name: me.nickname ?? me.realName })}</h1>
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
          current !== "loading" && (
            <>
              <h2>{t(running ? "play.running" : "play.heading")}</h2>
              <p>{running ? t("play.runningBody", { hand: current.hand }) : t("play.body")}</p>
              <Link className="button" href={running ? `/game/${current.id}` : "/new"}>
                {t(running ? "play.open" : "play.start")}
              </Link>
            </>
          )
        )}
        <Seat player={me} />
      </section>
      <Link className="text-link" href="/you">
        {t("play.action")}
      </Link>
    </>
  );
}
