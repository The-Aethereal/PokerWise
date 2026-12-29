import { Link, useSearch } from "wouter";
import { balances, detailed, simplified } from "../../ledger/book";
import { useText } from "../i18n";
import { Amount, GameRow, useSemester, Who, WithLedger } from "./common";

/** The games behind one player's balance. */
export function PlayerPage({ id }: { id: string }) {
  const t = useText();
  return (
    <WithLedger>
      {(data) => {
        const semester = useSemester(data);
        const balance = balances(semester?.games ?? []).find((b) => b.id === id);
        if (!semester || !balance) return <Missing />;
        const games = semester.games.filter((g) => g.nets.some((n) => n.id === id)).reverse();
        return (
          <>
            <Back to={`/ledger?s=${semester.seq}`} />
            <h1>{balance.name}</h1>
            <p className="big-amount">
              <Amount value={balance.change} />
              <span className="help"> {semester.name}</span>
            </p>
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
      }}
    </WithLedger>
  );
}

/** The games behind one debt. */
export function DebtPage({ from, to }: { from: string; to: string }) {
  const t = useText();
  const view = new URLSearchParams(useSearch()).get("v") === "detailed" ? "detailed" : "simplified";
  return (
    <WithLedger>
      {(data) => {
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
      }}
    </WithLedger>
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
