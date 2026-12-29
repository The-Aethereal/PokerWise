import { useMemo, useState } from "react";
import { describeHand, describeHole } from "../../cards/evaluator";
import { winChances } from "../../cards/odds";
import type { SeenCard } from "../../cards/fair";
import type { GameView } from "../../shared/games";
import { Back, Face } from "../art/Cards";
import { chips, useText, type TextKey } from "../i18n";
import { Sheet } from "../Sheet";
import { checkCards, seenCards, type FairPlay } from "./fairPlay";

type T = ReturnType<typeof useText>;

/** "Pair of kings", "Flush, ace high" and so on. */
export function handName(t: T, hole: string[], board: string[]): string {
  const { kind, ranks } = board.length >= 3 ? describeHand([...hole, ...board]) : describeHole(hole);
  const [a, b] = ranks;
  return t(`hand.${kind}`, { a: t(`rank.${a}` as TextKey), as: t(`ranks.${a}` as TextKey), bs: b ? t(`ranks.${b}` as TextKey) : "" });
}

/** The player's own two cards, and the board, large enough to read at arm's length. */
export function MyCards({ game, mine, folded }: { game: GameView; mine: SeenCard[]; folded: boolean }) {
  const t = useText();
  const board = game.cards!.board.map((c) => c.card);
  const between = game.state.phase === "between";
  const hole = mine.map((c) => c.card);
  return (
    <div className={folded ? "my-cards folded" : "my-cards"}>
      <div className="my-hole">
        {hole.map((c) => (
          <Face key={c} card={c} />
        ))}
      </div>
      <div className="my-board">
        {[0, 1, 2, 3, 4].map((i) => (board[i] ? <Face key={i} card={board[i]} /> : <span key={i} className="slot" />))}
      </div>
      {!folded && !between && <p className="my-hand">{t("own.youHave", { hand: handName(t, hole, board) })}</p>}
    </div>
  );
}

/** With a table screen, the phone lies on the table: cards face down until someone holds them. */
export function PeekCards({ game, mine, me }: { game: GameView; mine: SeenCard[] | null; me: string }) {
  const t = useText();
  const [open, setOpen] = useState(false);
  const { state } = game;
  const seat = state.seats.find((s) => s.id === me);
  const board = game.cards?.board.map((c) => c.card) ?? [];
  const pot = state.seats.reduce((n, s) => n + s.inPot, 0);
  const hold = { onPointerDown: () => setOpen(true), onPointerUp: () => setOpen(false), onPointerLeave: () => setOpen(false), onPointerCancel: () => setOpen(false) };
  const key = (down: boolean) => (e: React.KeyboardEvent) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      setOpen(down);
    }
  };
  return (
    <section className="peek" aria-label={t("peek.title")}>
      <dl className="peek-facts">
        <div>
          <dt>{t("game.pot")}</dt>
          <dd>{chips(pot)}</dd>
        </div>
        <div>
          <dt>{t("peek.stack")}</dt>
          <dd>{chips(seat?.stack ?? 0)}</dd>
        </div>
      </dl>
      {mine ? (
        <button type="button" className={seat?.folded ? "peek-cards folded" : "peek-cards"} aria-pressed={open} aria-label={open ? undefined : t("peek.hold")} {...hold} onKeyDown={key(true)} onKeyUp={key(false)} onBlur={() => setOpen(false)} onContextMenu={(e) => e.preventDefault()}>
          {mine.map((c) => (open ? <Face key={c.dealt} card={c.card} /> : <Back key={c.dealt} />))}
        </button>
      ) : (
        <div className="peek-cards empty" />
      )}
      <p className="help">{!mine ? t("peek.none") : open ? handName(t, mine.map((c) => c.card), board) : t("peek.hold")}</p>
    </section>
  );
}

/** Each face-up hand's chance to win, while cards are still to come. Worked out on this device from public cards. */
export function useChances(game: GameView): Record<string, number> {
  const cards = game.cards;
  const hand = game.state.hand;
  // In the second run, the cards count that lay there when the betting ended, and then its own.
  const second = cards && hand?.twice && cards.board.length === 5;
  const board = !cards ? [] : second ? [...cards.board.slice(0, 5 - hand.cardsToCome), ...cards.board2] : cards.board;
  const ids = cards && game.state.phase === "showdown" && board.length < 5 ? game.state.seats.filter((s) => cards.shown[s.id] && !s.folded).map((s) => s.id) : [];
  const key = ids.length > 1 ? `${ids.join()} ${board.map((c) => c.card).join()}` : "";
  return useMemo(() => {
    if (!key) return {};
    const chances = winChances(ids.map((id) => cards!.shown[id]!.map((c) => c.card)), board.map((c) => c.card));
    return Object.fromEntries(ids.map((id, i) => [id, chances[i]!]));
  }, [key]);
}

export function FairMark({ play, onOpen }: { play: FairPlay; onOpen: () => void }) {
  const t = useText();
  const { result, failures } = play;
  const bad = failures.length > 0 || (result && !result.ok);
  return (
    <button className={bad ? "fair-mark bad" : "fair-mark"} type="button" onClick={onOpen}>
      {t(bad ? "fair.bad" : !result ? "fair.checking" : result.ok && result.took ? "fair.good" : "fair.partly")}
    </button>
  );
}

export function FairSheet({ game, play, me, onClose }: { game: GameView; play: FairPlay; me: string | null; onClose: () => void }) {
  const t = useText();
  const [again, setAgain] = useState<"no" | "running" | "done">("no");
  const [result, setResult] = useState(play.result);
  const cards = game.cards;
  if (!cards) return null;
  const now = again === "no" ? play.result : result;
  const { fair } = cards;
  const names = Object.keys(fair.commits).map((id) => game.names[id]?.realName ?? "");
  const dealtIn = me !== null && fair.order.includes(me);
  async function check() {
    setAgain("running");
    setResult(await checkCards(cards!, play.mine, me));
    setAgain("done");
  }
  return (
    <Sheet title={t("fair.title")} onClose={onClose}>
      {play.failures.length > 0 && (
        <div className="notice" role="alert">
          {play.failures.map((f) => (
            <p key={f.hand}>
              <strong>{t("game.hand", { number: f.hand })}</strong> {t(`fair.problem.${f.problem}`)}
            </p>
          ))}
          <button className="button quiet" type="button" onClick={play.dismiss}>
            {t("fair.dismiss")}
          </button>
        </div>
      )}
      <p className={now && !now.ok ? "status problem" : "status"} role="status">
        {!now ? t("fair.checking") : !now.ok ? t(`fair.problem.${now.problem}`) : now.took ? t("fair.goodBody", { count: now.cards }) : t(dealtIn ? "fair.withoutYou" : "fair.watching", { count: now.cards })}
      </p>
      <ol className="fair-steps">
        <li>{t("fair.step1")}</li>
        <li>{t("fair.step2", { names: names.join(", ") })}</li>
        <li>{t("fair.step3")}</li>
        <li>{t("fair.step4")}</li>
        <li>{t("fair.step5")}</li>
      </ol>
      <button className="button wide" type="button" aria-disabled={again === "running"} onClick={check}>
        {t(again === "done" ? "fair.checkedAgain" : "fair.check")}
      </button>
      <p className="help">{t("fair.limits")}</p>
      <details>
        <summary>{t("fair.data")}</summary>
        <pre className="fair-data" tabIndex={0}>
          {JSON.stringify({ ...fair, seen: seenCards(cards, play.mine, me) }, null, 1)}
        </pre>
      </details>
    </Sheet>
  );
}
