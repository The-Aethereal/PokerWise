import { useState } from "react";
import { showsFirst } from "../../engine/engine";
import type { Hand } from "../../engine/types";
import { Names } from "../art/Names";
import { useText } from "../i18n";
import { potName } from "./Felt";
import type { GameControl } from "./useGame";

export function Showdown({ control }: { control: GameControl }) {
  const t = useText();
  const { state, names } = control.game;
  const hand = state.hand!;
  const index = hand.pots.findIndex((p) => !p.shares);
  const first = names[showsFirst(state)!]!.realName;
  return (
    <>
      <p className="instruction">{hand.cardsToCome > 0 ? t("showdown.runOut", { count: hand.cardsToCome }) : t("showdown.first", { name: first })}</p>
      <PickWinner key={index} control={control} hand={hand} index={index} />
    </>
  );
}

/** The best hand in one pot is also the best in later pots it can win, so it starts out chosen there. */
function likelyWinners(hand: Hand, index: number): string[] {
  const before = hand.pots[index - 1]?.shares ?? [];
  return before.map((s) => s.id).filter((id) => hand.pots[index]!.eligible.includes(id));
}

function PickWinner({ control, hand, index }: { control: GameControl; hand: Hand; index: number }) {
  const t = useText();
  const { names } = control.game;
  const pot = hand.pots[index]!;
  const [winners, setWinners] = useState(() => likelyWinners(hand, index));
  const [chop, setChop] = useState(winners.length > 1);
  const several = hand.pots.length > 1;

  const tap = (id: string) => {
    if (!chop) setWinners([id]);
    else setWinners(winners.includes(id) ? winners.filter((w) => w !== id) : [...winners, id]);
  };
  const ready = chop ? winners.length > 1 : winners.length === 1;
  return (
    <>
      <div role="status">
        <h2>{several ? t("showdown.whoOf", { pot: potName(t, index), amount: pot.amount }) : t("showdown.who", { amount: pot.amount })}</h2>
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
      <button className="button wide" type="button" aria-disabled={!ready} onClick={() => ready && control.send({ type: "award", pot: index, winners })}>
        {!ready ? t(chop ? "showdown.pickSeveral" : "showdown.pickOne") : chop ? t("showdown.split", { amount: pot.amount, count: winners.length }) : t("showdown.give", { amount: pot.amount, name: names[winners[0]!]!.realName })}
      </button>
    </>
  );
}
