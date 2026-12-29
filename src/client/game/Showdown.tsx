import { useState } from "react";
import { showsFirst } from "../../engine/engine";
import type { Hand } from "../../engine/types";
import type { GameView } from "../../shared/games";
import { Names } from "../art/Names";
import { useText } from "../i18n";
import { RunTwice } from "./Extras";
import { potName } from "./Felt";
import type { GameControl } from "./useGame";

/** One phone: the operator says who won. */
export function Showdown({ control }: { control: GameControl }) {
  const index = openPot(control.game);
  return (
    <>
      <ShowdownLine game={control.game} />
      <RunTwice control={control} />
      <PickWinner key={`${index} ${control.game.state.hand!.twice}`} game={control.game} index={index} onPick={(winners) => void control.send({ type: "award", pot: index, winners })} />
    </>
  );
}

export const openPot = ({ state }: GameView) => state.hand!.pots.findIndex((p) => !p.shares);

export function ShowdownLine({ game: { state, names } }: { game: GameView }) {
  const t = useText();
  const { cardsToCome, twice } = state.hand!;
  return <p className="instruction">{cardsToCome > 0 ? t(twice ? "showdown.runOutTwice" : "showdown.runOut", { count: cardsToCome }) : t("showdown.first", { name: names[showsFirst(state)!]!.realName })}</p>;
}

/** The best hand in one pot is also the best in later pots it can win, so it starts out chosen there. */
function likelyWinners(hand: Hand, index: number): string[] {
  const board = hand.pots[index]!.board;
  const before = hand.pots.slice(0, index).findLast((p) => p.board === board)?.shares ?? [];
  return before.map((s) => s.id).filter((id) => hand.pots[index]!.eligible.includes(id));
}

interface PickProps {
  game: GameView;
  index: number;
  /** With own phones this is one answer among several, so the button says so. */
  own?: boolean;
  onPick: (winners: string[]) => void;
}

export function PickWinner({ game, index, own, onPick }: PickProps) {
  const t = useText();
  const { names } = game;
  const hand = game.state.hand!;
  const pot = hand.pots[index]!;
  const [winners, setWinners] = useState(() => likelyWinners(hand, index));
  const [chop, setChop] = useState(winners.length > 1);
  const several = hand.pots.length > 1;

  const tap = (id: string) => {
    if (!chop) setWinners([id]);
    else setWinners(winners.includes(id) ? winners.filter((w) => w !== id) : [...winners, id]);
  };
  const ready = chop ? winners.length > 1 : winners.length === 1;
  const label = () => {
    if (!ready) return t(chop ? "showdown.pickSeveral" : "showdown.pickOne");
    if (chop) return t(own ? "claim.split" : "showdown.split", { amount: pot.amount, count: winners.length });
    return t(own ? "claim.give" : "showdown.give", { amount: pot.amount, name: names[winners[0]!]!.realName });
  };
  return (
    <>
      <div role="status">
        <h2>{several ? t("showdown.whoOf", { pot: potName(t, hand.pots, index), amount: pot.amount }) : t("showdown.who", { amount: pot.amount })}</h2>
      </div>
      {several && <p className="help">{t(index === 0 ? "showdown.mainHelp" : "showdown.sideHelp")}</p>}
      <div className="winners" role="group" aria-label={t(chop ? "showdown.pickSeveral" : "showdown.pickOne")}>
        {pot.eligible.map((id) => (
          <button key={id} type="button" className="winner" aria-pressed={winners.includes(id)} onClick={() => tap(id)}>
            <Names who={names[id]!} />
          </button>
        ))}
      </div>
      <button
        type="button"
        className="chop"
        aria-pressed={chop}
        onClick={() => {
          setChop(!chop);
          if (chop) setWinners([]);
        }}
      >
        {t("showdown.chop")}
      </button>
      {chop && <p className="help">{t("showdown.chopHelp")}</p>}
      <button className="button wide" type="button" aria-disabled={!ready} onClick={() => ready && onPick(winners)}>
        {label()}
      </button>
    </>
  );
}
