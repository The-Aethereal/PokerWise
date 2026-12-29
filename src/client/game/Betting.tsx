import { useEffect, useState } from "react";
import { options, type Options } from "../../engine/engine";
import type { GameState } from "../../engine/types";
import type { TableCommand } from "../../shared/games";
import { Names } from "../art/Names";
import { chips, useText } from "../i18n";
import { useHints } from "../learn/hints";
import { Sheet } from "../Sheet";
import type { GameControl } from "./useGame";

export const DEAL = { preflop: "deal.preflop", flop: "deal.flop", turn: "deal.turn", river: "deal.river" } as const;

export function Betting({ control, own }: { control: GameControl; own?: boolean }) {
  const t = useText();
  const { state, names } = control.game;
  const [raising, setRaising] = useState(false);
  const [allIn, setAllIn] = useState<{ command: TableCommand; amount: number } | null>(null);
  const [folding, setFolding] = useState(false);
  const can = options(state)!;
  const hints = useHints();
  useEffect(() => {
    setRaising(false);
    setAllIn(null);
    setFolding(false);
  }, [control.game.turn]);

  const player = can.player;
  const seat = state.seats.find((s) => s.id === player)!;
  const name = names[player]!;
  const opening = state.hand!.currentBet === 0;

  /** Sends at once, or asks first when it would put the player all-in. */
  const choose = (command: TableCommand, added: number) => {
    if (added === seat.stack) setAllIn({ command, amount: seat.stack });
    else void control.send(command);
  };

  return (
    <>
      {!raising && <p className="instruction">{streetIsNew(state) && !control.game.cards ? t(DEAL[state.hand!.street]) : t(`street.${state.hand!.street}`)}</p>}
      <div className="turn-line" role="status">
        {own ? (
          <strong className="your-turn">{t("own.yourTurn")}</strong>
        ) : (
          <>
            <Names who={name} />
            <span className="turn-word">{t("game.toAct")}</span>
          </>
        )}
      </div>
      {raising && can.raise ? (
        <Raise stack={seat.stack + seat.bet} raise={can.raise} step={state.blinds.smallBlind} opening={opening} onBack={() => setRaising(false)} onChoose={(to) => choose({ type: "raise", player, to }, to - seat.bet)} />
      ) : (
        <>
          <div className="actions">
            <button className="button quiet" type="button" onClick={() => (can.canCheck && hints ? setFolding(true) : control.send({ type: "fold", player }))}>
              {t("act.fold")}
            </button>
            {can.canCheck ? (
              <button className="button" type="button" onClick={() => control.send({ type: "check", player })}>
                {t("act.check")}
              </button>
            ) : (
              <button className="button" type="button" onClick={() => choose({ type: "call", player }, can.call)}>
                {t("act.call", { amount: can.call })}
              </button>
            )}
            {can.raise && (
              <button className="button strong" type="button" onClick={() => setRaising(true)}>
                {t(opening ? "act.bet" : "act.raise")}
              </button>
            )}
          </div>
          {hints && <p className="help">{explain(t, can, opening)}</p>}
        </>
      )}
      {folding && (
        <Sheet title={t("foldFree.title")} onClose={() => setFolding(false)}>
          <p>{t("foldFree.body")}</p>
          <button className="button wide" type="button" onClick={() => control.send({ type: "check", player })}>
            {t("act.check")}
          </button>
          <button className="button quiet wide" type="button" onClick={() => control.send({ type: "fold", player })}>
            {t("foldFree.yes")}
          </button>
        </Sheet>
      )}
      {allIn && (
        <Sheet title={own ? t("allIn.own") : t("allIn.title", { name: name.realName })} onClose={() => setAllIn(null)}>
          <p>{t(own ? "allIn.ownBody" : "allIn.body", { amount: allIn.amount })}</p>
          <button className="button wide" type="button" onClick={() => control.send(allIn.command)}>
            {t("allIn.yes", { amount: allIn.amount })}
          </button>
          <button className="button quiet wide" type="button" onClick={() => setAllIn(null)}>
            {t("allIn.no")}
          </button>
        </Sheet>
      )}
    </>
  );
}

/** Nobody has acted since the last cards, so the dealer still needs to hear what to do. */
export function streetIsNew(state: GameState): boolean {
  return state.seats.every((s) => !s.dealtIn || !s.acted);
}

function explain(t: ReturnType<typeof useText>, can: Options, opening: boolean): string {
  const parts = [can.canCheck ? t("help.check") : t("help.call", { amount: can.call })];
  if (can.raise) parts.push(t(opening ? "help.bet" : "help.raise", { amount: can.raise.min }));
  else if (!can.canCheck) parts.push(t("help.noRaise"));
  parts.push(t("help.fold"));
  return parts.join(" ");
}

interface RaiseProps {
  stack: number;
  raise: NonNullable<Options["raise"]>;
  step: number;
  opening: boolean;
  onBack: () => void;
  onChoose: (to: number) => void;
}

function Raise({ stack, raise, step, opening, onBack, onChoose }: RaiseProps) {
  const t = useText();
  const { min, max } = raise;
  const [text, setText] = useState(String(min));
  const amount = Number(text);
  const fine = amount >= min && amount <= max;
  const set = (n: number) => setText(String(Math.min(max, Math.max(min, n))));
  const sizes = [
    { text: "size.min", to: min },
    { text: "size.half", to: raise.halfPot },
    { text: "size.pot", to: raise.pot },
    { text: "size.allIn", to: max },
  ] as const;
  return (
    <div className="raise">
      <div className="raise-row">
        <button className="step" type="button" aria-label={t("raise.less")} onClick={() => set(amount - step)}>
          −
        </button>
        <input className="raise-amount" inputMode="numeric" autoComplete="off" aria-label={t("raise.amount")} aria-invalid={!fine} value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 8))} />
        <button className="step" type="button" aria-label={t("raise.more")} onClick={() => set(amount + step)}>
          +
        </button>
      </div>
      <input className="slider" type="range" min={min} max={max} value={fine ? amount : min} aria-label={t("raise.slider")} onChange={(e) => setText(e.target.value)} />
      <div className="sizes">
        {sizes.map((size) => (
          <button key={size.text} type="button" aria-pressed={amount === size.to} onClick={() => set(size.to)}>
            {t(size.text)}
          </button>
        ))}
      </div>
      <p className={fine ? "help" : "status problem"} role="status">
        {t(max === stack ? "raise.range" : "raise.rangeStack", { min, max, stack })}
      </p>
      <div className="actions two">
        <button className="button quiet" type="button" onClick={onBack}>
          {t("back")}
        </button>
        <button className="button" type="button" aria-disabled={!fine} onClick={() => fine && onChoose(amount)}>
          {amount === max ? t("act.allIn", { amount: chips(max) }) : t(opening ? "act.betTo" : "act.raiseTo", { amount })}
        </button>
      </div>
    </div>
  );
}
