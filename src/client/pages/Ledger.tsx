import { useState } from "react";
import { Link, useLocation } from "wouter";
import { balances, detailed, simplified, type Semester } from "../../ledger/book";
import { toCSV } from "../../ledger/csv";
import { fingerprint } from "../../ledger/chain";
import { Chip } from "../art/Chip";
import { chips, signed, translate, useText } from "../i18n";
import { download } from "../download";
import { Amount, GameRow, useSemester, Who, WithLedger } from "../ledger/common";
import { useLedger, type LedgerData } from "../ledger/store";
import { gameTitle, showMoment } from "../ledger/titles";

const TABS = [
  { path: "/ledger", text: "ledger.balances" },
  { path: "/ledger/debts", text: "ledger.debts" },
  { path: "/ledger/games", text: "ledger.games" },
  { path: "/ledger/leaders", text: "ledger.leaders" },
] as const;
export type Tab = (typeof TABS)[number]["path"];

export function Ledger({ tab }: { tab: Tab }) {
  return <WithLedger>{(data) => <Loaded data={data} tab={tab} />}</WithLedger>;
}

function Loaded({ data, tab }: { data: LedgerData; tab: Tab }) {
  const t = useText();
  const { me } = useLedger();
  const [path, go] = useLocation();
  const semester = useSemester(data);
  const { semesters } = data.book;
  const old = semester && semester !== (data.book.open ?? semesters.at(-1));
  const query = old ? `?s=${semester.seq}` : "";
  return (
    <>
      <div className="ledger-head">
        <h1>{semester?.name ?? t("ledger.title")}</h1>
        {semester?.closedAt && <span className="tag">{t("ledger.archived")}</span>}
        {semesters.length > 1 && (
          <select aria-label={t("ledger.semester")} value={semester!.seq} onChange={(e) => go(`${path}?s=${e.target.value}`)}>
            {[...semesters].reverse().map((s) => (
              <option key={s.seq} value={s.seq}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {!semester ? (
        <section className="empty">
          <EmptyArt />
          <h2>{t("ledger.noneHeading")}</h2>
          <p>{t(me.admin ? "ledger.noneAdmin" : "ledger.noneBody")}</p>
        </section>
      ) : (
        <>
          <nav className="tabs" aria-label={t("ledger.title")}>
            {TABS.map((x) => (
              <Link key={x.path} href={x.path + query} aria-current={x.path === tab ? "page" : undefined}>
                {t(x.text)}
              </Link>
            ))}
          </nav>
          {semester.games.length === 0 ? (
            <section className="empty">
              <EmptyArt />
              <h2>{t("ledger.heading")}</h2>
              <p>{t("ledger.body")}</p>
            </section>
          ) : tab === "/ledger" ? (
            <Balances semester={semester} />
          ) : tab === "/ledger/debts" ? (
            <Debts semester={semester} />
          ) : tab === "/ledger/leaders" ? (
            <Leaders semester={semester} data={data} />
          ) : (
            <Games semester={semester} data={data} />
          )}
        </>
      )}
      <ul className="link-list">
        <li>
          <Link href="/ledger/check">{t("ledger.check")}</Link>
        </li>
        <li>
          <Link href="/ledger/history">{t("ledger.history")}</Link>
        </li>
        {me.admin && (
          <li>
            <Link href="/ledger/admin">{t("ledger.admin")}</Link>
          </li>
        )}
      </ul>
    </>
  );
}

function EmptyArt() {
  return (
    <svg className="empty-art" viewBox="0 0 120 64" aria-hidden="true">
      <Chip x={34} y={34} r={24} tone="text" />
      <Chip x={82} y={34} r={24} />
    </svg>
  );
}

function Balances({ semester }: { semester: Semester }) {
  const t = useText();
  return (
    <section className="ledger-section">
      <p className="help">{t("ledger.balancesHelp")}</p>
      <ol className="ledger-list ranked">
        {balances(semester.games).map((b) => (
          <li key={b.id}>
            <Link className="ledger-row" href={`/ledger/player/${encodeURIComponent(b.id)}?s=${semester.seq}`}>
              <Who person={b} />
              <Amount value={b.change} />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

const VIEW = "pokerwise.debts";
type View = "simplified" | "detailed";

function Debts({ semester }: { semester: Semester }) {
  const t = useText();
  const [view, setView] = useState<View>(() => (read(VIEW) === "detailed" ? "detailed" : "simplified"));
  const debts = view === "simplified" ? simplified(balances(semester.games)) : detailed(semester.games);
  const choose = (next: View) => {
    setView(next);
    write(VIEW, next); // on this device only
  };
  return (
    <section className="ledger-section">
      <div className="switch" role="group" aria-label={t("debts.view")}>
        {(["simplified", "detailed"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => choose(v)}>
            {t(`debts.${v}`)}
          </button>
        ))}
      </div>
      <p className="help">{t(`debts.${view}Help`)}</p>
      {debts.length === 0 && <p>{t("debts.none")}</p>}
      <ul className="ledger-list">
        {debts.map((d) => (
          <li key={`${d.from.id} ${d.to.id}`}>
            <Link className="ledger-row" href={`/ledger/debt/${encodeURIComponent(d.from.id)}/${encodeURIComponent(d.to.id)}?s=${semester.seq}&v=${view}`}>
              <span className="debt">
                {/* Languages put "owes" in different places, so the sentence decides the order. */}
                {t("debts.row", { from: "<from>", to: "<to>" })
                  .split(/(<from>|<to>)/)
                  .map((part) => part.trim())
                  .filter(Boolean)
                  .map((part) =>
                    part === "<from>" ? (
                      <Who key={part} person={d.from} />
                    ) : part === "<to>" ? (
                      <Who key={part} person={d.to} />
                    ) : (
                      <span key={part} className="debt-word">
                        {part}
                      </span>
                    ),
                  )}
              </span>
              <span className="amount">{t("debts.chips", { amount: d.amount })}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Leaders({ semester, data }: { semester: Semester; data: LedgerData }) {
  const t = useText();
  const [all, setAll] = useState(false);
  const games = all ? data.book.semesters.flatMap((s) => s.games) : semester.games;
  const rows = balances(games).map((b) => {
    const nights = games.flatMap((g) => g.nets.filter((n) => n.id === b.id).map((n) => n.change));
    return { ...b, games: nights.length, best: Math.max(...nights) };
  });
  return (
    <section className="ledger-section">
      <div className="switch" role="group" aria-label={t("leaders.which")}>
        <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
          {semester.name}
        </button>
        <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
          {t("leaders.all")}
        </button>
      </div>
      <table className="net">
        <thead>
          <tr>
            <th scope="col">{t("net.player")}</th>
            <th scope="col">{t("ledger.games")}</th>
            <th scope="col">{t("leaders.best")}</th>
            <th scope="col">{t("net.net")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">
                <Link href={`/ledger/player/${encodeURIComponent(r.id)}?s=${semester.seq}`}>
                  <Who person={r} />
                </Link>
              </th>
              <td>{chips(r.games)}</td>
              <td>{signed(r.best)}</td>
              <td className={r.change > 0 ? "up" : undefined}>{signed(r.change)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Games({ semester, data }: { semester: Semester; data: LedgerData }) {
  const t = useText();
  const { me } = useLedger();
  const [mine, setMine] = useState(false);
  const games = semester.games.filter((g) => !mine || g.players.some((p) => p.id === me.id)).reverse();
  return (
    <section className="ledger-section">
      <div className="switch" role="group" aria-label={t("games.show")}>
        <button type="button" aria-pressed={!mine} onClick={() => setMine(false)}>
          {t("games.all")}
        </button>
        <button type="button" aria-pressed={mine} onClick={() => setMine(true)}>
          {t("games.mine")}
        </button>
      </div>
      {games.length === 0 && <p>{t("games.noneMine")}</p>}
      <ul className="ledger-list">
        {games.map((g) => (
          <GameRow key={g.seq} game={g} />
        ))}
      </ul>
      {games.length > 0 && (
        <button className="button quiet" type="button" onClick={() => download(new Blob(["\ufeff", csv(games, data)], { type: "text/csv" }), `${semester.name}.csv`)}>
          {t("games.csv")}
        </button>
      )}
    </section>
  );
}

function csv(games: Semester["games"], data: LedgerData): string {
  const t = translate;
  const head = [t("csv.entry"), t("csv.fingerprint"), t("csv.date"), t("csv.game"), t("net.player"), t("net.bought"), t("net.final"), t("net.net"), t("csv.corrected")];
  const rows = games.flatMap((g) =>
    g.players.map((p) => [g.latest, fingerprint(data.entries[g.latest - 1]!.hash), showMoment(g.result.startedAt), gameTitle(t, g.result), p.name, p.boughtIn, p.stack, p.stack - p.boughtIn, t(g.corrections.length ? "yes" : "no")]),
  );
  return toCSV([head, ...rows]);
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is blocked. The choice lasts until the page closes.
  }
}
