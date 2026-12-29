import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import type { PlayerStats } from "../../shared/games";
import { loadStats } from "../api";
import { balances, detailed, simplified } from "../../ledger/book";
import { chips, signed, useText } from "../i18n";
import { Amount, GameRow, useSemester, Who, WithLedger } from "./common";
import { useLedger, type LedgerData } from "./store";

/** The games behind one player's balance. */
export const PlayerPage = ({ id }: { id: string }) => <WithLedger>{(data) => <Player data={data} id={id} />}</WithLedger>;

function Player({ data, id }: { data: LedgerData; id: string }) {
  const t = useText();
  const semester = useSemester(data);
  const balance = balances(semester?.games ?? []).find((b) => b.id === id);
  const known = balance ?? (data.names[id] ? { id, name: data.names[id].realName, change: 0 } : null);
  if (!semester || !known) return <Missing />;
  const games = semester.games.filter((g) => g.nets.some((n) => n.id === id)).reverse();
  return (
    <>
      <Back to={`/ledger?s=${semester.seq}`} />
      <h1>{known.name}</h1>
      <p className="big-amount">
        <Amount value={known.change} />
        <span className="help"> {semester.name}</span>
      </p>
      <Stats id={id} data={data} />
      <section className="ledger-section">
        <h2>{t("player.games")}</h2>
        <ul className="ledger-list">
          {games.map((g) => (
            <GameRow key={g.seq} game={g} net={g.nets.find((n) => n.id === id)!.change} />
          ))}
        </ul>
      </section>
    </>
  );
}

/** The games behind one debt. */
export const DebtPage = (pair: { from: string; to: string }) => <WithLedger>{(data) => <DebtBetween data={data} {...pair} />}</WithLedger>;

function DebtBetween({ data, from, to }: { data: LedgerData; from: string; to: string }) {
  const t = useText();
  const view = new URLSearchParams(useSearch()).get("v") === "detailed" ? "detailed" : "simplified";
  const semester = useSemester(data);
  const all = semester ? (view === "simplified" ? simplified(balances(semester.games)) : detailed(semester.games)) : [];
  const debt = all.find((d) => d.from.id === from && d.to.id === to);
  if (!semester || !debt) return <Missing />;
  const both = [debt.from, debt.to];
  const back = `/ledger/debts?s=${semester.seq}`;
  if (view === "detailed") {
    // Within one game, a debt runs one way only between two people.
    const parts = semester.games.flatMap((game) => {
      const d = simplified(game.nets).find((x) => both.some((p) => p.id === x.from.id) && both.some((p) => p.id === x.to.id));
      return d ? [{ game, amount: d.from.id === from ? d.amount : -d.amount }] : [];
    });
    return (
      <>
        <Back to={back} />
        <DebtTitle debt={debt} />
        <p>{t("debt.detailedWhy", { name: debt.from.name })}</p>
        <ul className="ledger-list">
          {parts.reverse().map(({ game, amount }) => (
            <GameRow key={game.seq} game={game} net={amount} />
          ))}
        </ul>
      </>
    );
  }
  return (
    <>
      <Back to={back} />
      <DebtTitle debt={debt} />
      <p>{t("debt.simplifiedWhy")}</p>
      {both.map((person) => (
        <section key={person.id} className="ledger-section">
          <h2>
            <Who person={person} /> <Amount value={balances(semester.games).find((b) => b.id === person.id)!.change} />
          </h2>
          <ul className="ledger-list">
            {semester.games
              .filter((g) => g.nets.some((n) => n.id === person.id))
              .map((g) => <GameRow key={g.seq} game={g} net={g.nets.find((n) => n.id === person.id)!.change} />)
              .reverse()}
          </ul>
        </section>
      ))}
    </>
  );
}

function Stats({ id, data }: { id: string; data: LedgerData }) {
  const t = useText();
  const { me } = useLedger();
  const [stats, setStats] = useState<PlayerStats | null>(null);
  useEffect(() => {
    let current = true;
    loadStats(id).then((s) => current && setStats(s), () => {});
    return () => {
      current = false;
    };
  }, [id]);
  const nights = data.book.semesters.flatMap((s) => s.games).flatMap((g) => g.nets.filter((n) => n.id === id).map((n) => n.change));
  const style = stats?.style;
  const percent = (n: number | null) => (n === null ? "–" : t("seat.chance", { percent: n }));
  return (
    <section className="ledger-section" aria-label={t("stats.title")}>
      <dl className="stat-row">
        <Stat name={t("stats.games")} value={chips(nights.length)} />
        <Stat name={t("stats.net")} value={signed(nights.reduce((a, b) => a + b, 0))} />
        {stats && stats.biggestPot > 0 && <Stat name={t("stats.biggestPot")} value={chips(stats.biggestPot)} />}
      </dl>
      {style && style.hands > 0 && (
        <>
          <h2>{t("stats.style")}</h2>
          <dl className="stat-row">
            <Stat name={t("stats.joined")} value={percent(style.joined)} />
            <Stat name={t("stats.raised")} value={percent(style.raisedFirst)} />
            <Stat name={t("stats.aggression")} value={style.aggression === null ? "–" : String(style.aggression)} />
          </dl>
          <p className="help">
            {t("stats.styleHelp", { hands: style.hands })} {id === me.id && t(me.shareStyle ? "stats.shared" : "stats.private")}
          </p>
        </>
      )}
    </section>
  );
}

function Stat({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function DebtTitle({ debt }: { debt: { from: { name: string }; to: { name: string }; amount: number } }) {
  const t = useText();
  return <h1>{t("debt.title", { from: debt.from.name, to: debt.to.name, amount: debt.amount })}</h1>;
}

export function Back({ to }: { to: string }) {
  const t = useText();
  return (
    <Link className="text-link" href={to}>
      {t("ledger.back")}
    </Link>
  );
}

export function Missing() {
  const t = useText();
  return (
    <>
      <h1>{t("ledger.missing")}</h1>
      <p>{t("ledger.missingBody")}</p>
      <Back to="/ledger" />
    </>
  );
}
