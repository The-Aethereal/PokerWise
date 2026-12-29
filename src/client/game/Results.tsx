import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { GameView } from "../../shared/games";
import { Night } from "../ledger/Night";
import { ShareImage } from "../ledger/ShareImage";
import { useLedger } from "../ledger/store";
import { Names } from "../art/Names";
import { signed, chips, useText } from "../i18n";

/** Final stacks against what each player bought. The differences always add up to zero. */
export function Net({ game }: { game: GameView }) {
  const t = useText();
  const rows = game.state.seats.map((s) => ({ ...s, net: s.stack - s.boughtIn })).sort((a, b) => b.net - a.net);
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
              <Names who={game.names[r.id]!} />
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

export function Results({ game }: { game: GameView }) {
  const t = useText();
  const { data, reload } = useLedger();
  const semester = data?.book.semesters.find((s) => s.games.some((g) => g.result.game === game.id));
  const recorded = semester?.games.find((g) => g.result.game === game.id);
  const expected = game.state.handNumber > 0 && !recorded;
  const [looks, setLooks] = useState(0);
  // Phones hear that the game is over a moment before the ledger has it.
  useEffect(() => {
    if (!expected || looks > 5) return;
    const timer = setTimeout(() => void reload().then(() => setLooks(looks + 1)), looks === 0 ? 0 : 1500);
    return () => clearTimeout(timer);
  }, [expected, looks, reload]);
  return (
    <>
      <h1>{t("results.title")}</h1>
      <p>{t("results.hands", { count: game.state.handNumber })}</p>
      <Net game={game} />
      <p className="help">{t("results.zero")}</p>
      {expected && looks > 5 && <p className="status problem">{t("results.waiting")}</p>}
      {recorded && data && <Night game={game.id} data={data} />}
      {recorded && <ShareImage game={recorded} semester={semester!.name} hash={data!.entries[recorded.latest - 1]!.hash} />}
      <Link className="button" href={recorded ? `/ledger/game/${recorded.seq}` : "/"}>
        {t(recorded ? "results.ledger" : "results.done")}
      </Link>
    </>
  );
}
