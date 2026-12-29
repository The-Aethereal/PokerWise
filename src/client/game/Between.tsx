import { nextDealer, readyPlayers } from "../../engine/engine";
import type { GameView } from "../../shared/games";
import { useText } from "../i18n";
import { potName } from "./Felt";
import type { GameControl } from "./useGame";

export function Between({ control, onRebuy, onPlayers }: { control: GameControl; onRebuy: (id: string) => void; onPlayers: () => void }) {
  const t = useText();
  const { state, names } = control.game;
  const broke = state.seats.filter((s) => s.stack === 0 && !s.sittingOut);
  const canDeal = readyPlayers(state).length >= 2;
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
      <p className="instruction">{canDeal ? t("between.dealer", { name: name(nextDealer(state)!) }) : t("between.needTwo")}</p>
      <button className="button wide" type="button" aria-disabled={!canDeal} onClick={() => canDeal && control.send({ type: "deal" })}>
        {t("between.deal", { number: state.handNumber + 1 })}
      </button>
      <button className="button quiet wide" type="button" onClick={onPlayers}>
        {t("menu.players")}
      </button>
    </>
  );
}

export function WonList({ game: { state, names } }: { game: GameView }) {
  const t = useText();
  const pots = state.handNumber > 0 ? state.hand!.pots : [];
  if (pots.length === 0) return null;
  return (
    <ul className="won" role="status">
      {pots.flatMap((pot, i) =>
        pot.shares!.map(({ id, amount }) => (
          <li key={`${i}-${id}`}>
            {t(pot.shares!.length > 1 ? "won.share" : "won.pot", { name: names[id]!.realName, amount })}
            {pots.length > 1 && <span className="help"> {potName(t, i)}</span>}
          </li>
        )),
      )}
    </ul>
  );
}
