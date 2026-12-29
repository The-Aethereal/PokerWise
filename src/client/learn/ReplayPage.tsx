import { useEffect, useState } from "react";
import type { HandRecord, PlayerName } from "../../shared/games";
import { ApiError, loadHands } from "../api";
import { Felt } from "../game/Felt";
import { describe } from "../game/Sheets";
import { useText } from "../i18n";
import { Back } from "../ledger/People";
import { useLedger } from "../ledger/store";
import { ownCards } from "./ownCards";
import { framesOf } from "./replay";

/** Steps through the hands of a finished game. Hidden cards appear only if they were shown, except the viewer's own. */
export function ReplayPage({ game, entry }: { game: string; entry: number }) {
  const t = useText();
  const { me, data } = useLedger();
  const [hands, setHands] = useState<HandRecord[] | null>(null);
  const [failed, setFailed] = useState<"not_yours" | "offline" | null>(null);
  const [index, setIndex] = useState(0);
  const [at, setAt] = useState(0);
  useEffect(() => {
    let current = true;
    loadHands(game).then(
      (list) => current && setHands(list),
      (e: unknown) => current && setFailed(e instanceof ApiError && e.status === 404 ? "not_yours" : "offline"),
    );
    return () => {
      current = false;
    };
  }, [game]);

  const back = <Back to={`/ledger/game/${entry}`} />;
  if (failed || hands?.length === 0) {
    return (
      <>
        {back}
        <h1>{t("replay.title")}</h1>
        <p>{t(failed === "offline" ? "error.offline" : failed ? "replay.notYours" : "replay.none")}</p>
      </>
    );
  }
  if (!hands) return <p role="status">{t("loading")}</p>;

  const hand = hands[index]!;
  const names: Record<string, PlayerName> = Object.fromEntries(hand.seats.map((s) => [s.id, data?.names[s.id] ?? { realName: "", nickname: null, avatar: 0 }]));
  const frames = framesOf(hand, names);
  const frame = frames[Math.min(at, frames.length - 1)]!;
  const mine = ownCards(game, hand.number);
  const { cards } = frame.view;
  const view = cards && mine && !cards.shown[me.id] ? { ...frame.view, cards: { ...cards, shown: { ...cards.shown, [me.id]: mine } } } : frame.view;
  const choose = (next: number) => {
    setIndex(next);
    setAt(0);
  };
  return (
    <>
      {back}
      <h1>{t("replay.hand", { number: hand.number })}</h1>
      <label htmlFor="hand">{t("replay.choose")}</label>
      <select id="hand" value={index} onChange={(e) => choose(Number(e.target.value))}>
        {hands.map((h, i) => (
          <option key={h.number} value={i}>
            {t("game.hand", { number: h.number })}
          </option>
        ))}
      </select>
      <div className="replay">
        <Felt game={view} me={me.id} />
        <div className="replay-side">
          <div className="replay-words" role="status">
            {frame.events.map((e, i) => (
              <p key={i}>{describe(t, e, (id) => names[id]?.realName ?? "")}</p>
            ))}
          </div>
          <input className="slider" type="range" min={0} max={frames.length - 1} value={at} aria-label={t("replay.move")} onChange={(e) => setAt(Number(e.target.value))} />
          <div className="actions two-equal">
            <button className="button quiet" type="button" aria-disabled={at === 0} onClick={() => at > 0 && setAt(at - 1)}>
              {t("back")}
            </button>
            {at < frames.length - 1 ? (
              <button className="button" type="button" onClick={() => setAt(at + 1)}>
                {t("intro.next")}
              </button>
            ) : (
              <button className="button" type="button" aria-disabled={index === hands.length - 1} onClick={() => index < hands.length - 1 && choose(index + 1)}>
                {t("replay.nextHand")}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
