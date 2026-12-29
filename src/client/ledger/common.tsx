import type { ReactNode } from "react";
import { Link, useSearch } from "wouter";
import { gameTitle } from "./titles";
import { Names } from "../art/Names";
import type { Game, Semester } from "../../ledger/book";
import type { Change, Person, Row } from "../../ledger/types";
import { chips, signed, useText } from "../i18n";
import { useLedger, type LedgerData } from "./store";

/** The name written in the ledger, with today's nickname beside it. */
export function Who({ person }: { person: Person }) {
  const { data } = useLedger();
  return <Names who={{ realName: person.name, nickname: data?.names[person.id]?.nickname ?? null, avatar: 0 }} />;
}

/** Shows the page once the ledger is here, or says why it is not. */
export function WithLedger({ children }: { children: (data: LedgerData) => ReactNode }) {
  const t = useText();
  const { data, checked, failed, reload } = useLedger();
  if (data) return children(data);
  if (checked) {
    return (
      <>
        <h1>{t("ledger.title")}</h1>
        <p>{t("ledger.hidden")}</p>
        <button className="button" type="button" onClick={() => void reload()}>
          {t("check.again")}
        </button>
      </>
    );
  }
  if (!failed) return <p role="status">{t("loading")}</p>;
  return (
    <>
      <h1>{t("error.loadTitle")}</h1>
      <p>{t("error.loadBody")}</p>
      <button className="button" type="button" onClick={() => void reload()}>
        {t("error.retry")}
      </button>
    </>
  );
}

/** The semester named in the address, or else the open one, or the last one. */
export function useSemester(data: LedgerData): Semester | null {
  const asked = Number(new URLSearchParams(useSearch()).get("s"));
  const { semesters, open } = data.book;
  return semesters.find((s) => s.seq === asked) ?? open ?? semesters.at(-1) ?? null;
}

export const semesterOf = (data: LedgerData, game: Game) => data.book.semesters.find((s) => s.games.includes(game))!;

export function GameRow({ game, net }: { game: Game; net?: number }) {
  const t = useText();
  const { me } = useLedger();
  const mine = net ?? game.nets.find((n) => n.id === me.id)?.change;
  const objected = game.objections.some((o) => o.open);
  return (
    <li>
      <Link className="ledger-row" href={`/ledger/game/${game.seq}`}>
        <span className="row-main">
          <span>{gameTitle(t, game.result)}</span>
          {(objected || game.corrections.length > 0) && <span className={objected ? "row-flag alert" : "row-flag"}>{t(objected ? "game.objected" : "game.corrected")}</span>}
        </span>
        {mine !== undefined && <Amount value={mine} />}
      </Link>
    </li>
  );
}

export function Amount({ value }: { value: number }) {
  return <span className={value > 0 ? "amount up" : "amount"}>{signed(value)}</span>;
}

export function NetTable({ players }: { players: Row[] }) {
  const t = useText();
  const rows = players.map((p) => ({ ...p, net: p.stack - p.boughtIn })).sort((a, b) => b.net - a.net);
  return (
    <table className="net">
      <thead>
        <tr>
          <th scope="col">{t("net.player")}</th>
          <th scope="col">{t("net.bought")}</th>
          <th scope="col">{t("net.final")}</th>
          <th scope="col">{t("net.net")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <th scope="row">
              <Who person={r} />
            </th>
            <td>{chips(r.boughtIn)}</td>
            <td>{chips(r.stack)}</td>
            <td className={r.net > 0 ? "up" : undefined}>{signed(r.net)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface ChangesProps {
  changes: Change[];
  before: Row[];
  after: Row[];
  approvals?: string[];
}

/** Every figure that changes, old and new, so nobody agrees to something they were not shown. */
export function Changes({ changes, before, after, approvals }: ChangesProps) {
  const t = useText();
  return (
    <ul className="changes">
      {changes.map((c) => {
        const old = before.find((r) => r.id === c.id);
        const now = after.find((r) => r.id === c.id)!;
        return (
          <li key={c.id}>
            <Who person={c} />
            {approvals && <span className="help">{t(approvals.includes(c.id) ? "fix.agreed" : "fix.notYet")}</span>}
            <Amount value={c.change} />
            <span className="help figures">{t("fix.figures", { bought: old?.boughtIn ?? 0, newBought: now.boughtIn, final: old?.stack ?? 0, newFinal: now.stack })}</span>
          </li>
        );
      })}
    </ul>
  );
}
