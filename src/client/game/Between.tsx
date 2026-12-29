import { nextDealer, readyPlayers } from "../../engine/engine";
import type { GameView } from "../../shared/games";
import { useText } from "../i18n";
import type { Pot } from "../../engine/types";
import { handName } from "./Dealt";
import { BetweenExtras } from "./Extras";
import { potName } from "./Felt";
import type { GameControl } from "./useGame";

export function Between({ control, onRebuy, onPlayers }: { control: GameControl; onRebuy: (id: string) => void; onPlayers: () => void }) {
  const t = useText();
  const { state, names } = control.game;
  const broke = state.seats.filter((s) => s.stack === 0 && !s.sittingOut && !s.left && (!state.tournament || state.tournament.rebuys));
  const canDeal = readyPlayers(state).length >= 2;
  const champion = state.tournament && state.handNumber > 0 && !canDeal ? readyPlayers(state)[0] : undefined;
  const name = (id: string) => names[id]!.realName;
  return (
    <>
      <WonList game={control.game} />
      {broke.map((s) => (
        <div key={s.id} className="broke">
          <span>{t("between.broke", { name: name(s.id) })}</span>
          <button className="button quiet" type="button" onClick={() => onRebuy(s.id)}>
            {t("players.rebuy")}
          </button>
        </div>
      ))}
      <BetweenExtras control={control} me={null} />
      <p className="instruction">{champion ? t("tournament.won", { name: name(champion) }) : canDeal ? t("between.dealer", { name: name(nextDealer(state)!) }) : t("between.needTwo")}</p>
      <button className="button wide" type="button" aria-disabled={!canDeal} onClick={() => canDeal && control.send({ type: "deal" })}>
        {t("between.deal", { number: state.handNumber + 1 })}
      </button>
      <button className="button quiet wide" type="button" onClick={onPlayers}>
        {t("menu.players")}
      </button>
    </>
  );
}

export function WonList({ game }: { game: GameView }) {
  const { state } = game;
  const t = useText();
  const pots = state.handNumber > 0 ? state.hand!.pots : [];
  if (pots.length === 0) return null;
  return (
    <ul className="won" role="status">
      {pots.flatMap((pot, i) =>
        pot.shares!.map(({ id, amount }) => (
          <li key={`${i}-${id}`}>
            {wonLine(t, game, id, amount, pot, pot.shares!.length > 1)}
            {pots.length > 1 && <span className="help"> {potName(t, pots, i)}</span>}
          </li>
        )),
      )}
    </ul>
  );
}

/** "Asha wins 120 with a pair of eights", when the cards were seen. */
function wonLine(t: ReturnType<typeof useText>, { cards, names, state }: GameView, id: string, amount: number, pot: Pot, chop: boolean): string {
  const values = { name: names[id]!.realName, amount };
  const line = t(chop ? "won.share" : "won.pot", values);
  const hole = cards?.shown[id]?.map((c) => c.card);
  const board = cards && pot.board === 2 ? [...cards.board.slice(0, 5 - state.hand!.cardsToCome), ...cards.board2] : (cards?.board ?? []);
  return hole && board.length === 5 ? t("won.with", { line, hand: handName(t, hole, board.map((c) => c.card)) }) : line;
}
