import { useEffect, useState } from "react";
import { bountyWinners, canRunTwice, mayStraddle } from "../../engine/engine";
import { THROWS, type Throw } from "../../shared/config";
import { Throwable } from "../art/Throwable";
import { useText } from "../i18n";
import { NumberField } from "../NumberField";
import { Sheet } from "../Sheet";
import { play, useChoice } from "./feel";
import { useTableClock, type GameControl } from "./useGame";

/** Something everyone affected has to say yes to. */
export function OfferBox({ control, me }: { control: GameControl; me: string }) {
  const t = useText();
  const offer = control.game.offer!;
  const now = useTableClock(control);
  const asked = offer.asked.includes(me);
  const said = offer.yes.includes(me);
  const waiting = offer.asked.filter((id) => !offer.yes.includes(id)).map((id) => control.game.names[id]?.realName ?? "");
  return (
    <div className="vote" role="group" aria-labelledby="offer">
      <h2 id="offer">{t(`offer.${offer.kind}`, { amount: offer.amount })}</h2>
      <p className="help">{t(`offer.${offer.kind}Help`, { amount: offer.amount })}</p>
      {asked && !said ? (
        <div className="actions two-equal">
          <button className="button" type="button" onClick={() => control.send({ type: "answer", offer: offer.id, yes: true })}>
            {t("yes")}
          </button>
          <button className="button quiet" type="button" onClick={() => control.send({ type: "answer", offer: offer.id, yes: false })}>
            {t("no")}
          </button>
        </div>
      ) : (
        <p className="help">{t("offer.waiting", { names: waiting.join(", ") })}</p>
      )}
      <p className="help">{t("offer.time", { seconds: Math.max(0, Math.ceil((offer.endsAt - now) / 1000)) })}</p>
    </div>
  );
}

export function ExtrasSheet({ control, onClose }: { control: GameControl; onClose: () => void }) {
  const t = useText();
  const { state, mode, offer } = control.game;
  const { bomb, bounty } = state.extras;
  const usual = String(2 * state.blinds.bigBlind);
  const [amounts, setAmounts] = useState({ bomb: usual, bounty: usual });
  const alone = mode === "real-cards-one-phone";
  const ready = state.phase === "between" && !offer;
  const send = async (kind: "bomb" | "bounty", amount: number) => (await control.send({ type: kind, amount })) && onClose();
  return (
    <Sheet title={t("menu.extras")} onClose={onClose}>
      {state.tournament ? (
        <p>{t("extras.tournament")}</p>
      ) : (
        <>
          {!ready && <p className="status">{t("extras.between")}</p>}
          {(["bomb", "bounty"] as const).map((kind) => {
            const on = kind === "bomb" ? bomb : bounty;
            const amount = Number(amounts[kind]);
            const fine = ready && amount >= 1 && amount <= state.buyIn;
            return (
              <section key={kind} className="extra">
                <h3>{t(`extras.${kind}`)}</h3>
                <p>{t(`extras.${kind}Help`)}</p>
                {on > 0 ? (
                  <>
                    <p className="status">{t(`extras.${kind}On`, { amount: on })}</p>
                    <button className="button quiet" type="button" aria-disabled={!ready} onClick={() => ready && send(kind, 0)}>
                      {t("extras.off")}
                    </button>
                  </>
                ) : (
                  <>
                    <NumberField label={t("extras.amount")} value={amounts[kind]} onChange={(text) => setAmounts({ ...amounts, [kind]: text })} />
                    <button className="button" type="button" aria-disabled={!fine} onClick={() => fine && send(kind, amount)}>
                      {t(alone ? "extras.agreed" : "extras.propose")}
                    </button>
                  </>
                )}
              </section>
            );
          })}
        </>
      )}
      {control.problem && (
        <p className="status problem" role="alert">
          {t(control.problem)}
        </p>
      )}
    </Sheet>
  );
}

/** What can still be added between two hands. `me` is null on the one phone that runs a table. */
export function BetweenExtras({ control, me }: { control: GameControl; me: string | null }) {
  const t = useText();
  const { game } = control;
  const { state, names, mode, mayRabbit, cards } = game;
  const name = (id: string) => names[id]!.realName;
  const straddler = state.extras.straddler;
  const next = straddler ?? mayStraddle(state);
  const winners = mode === "online" || mode === "table-screen" ? [] : bountyWinners(state).filter((id) => me === null || id === me);
  return (
    <>
      {state.extras.bomb > 0 && <p className="status">{t("extras.bombOn", { amount: state.extras.bomb })}</p>}
      {winners.map((id) => (
        <button key={id} className="button quiet wide" type="button" onClick={() => control.send(me === null ? { type: "claimBounty", player: id } : { type: "startVote", kind: "bounty", player: id })}>
          {me === null ? t("extras.claimFor", { name: name(id), amount: state.extras.bounty }) : t("extras.claim", { amount: state.extras.bounty })}
        </button>
      ))}
      {next && (me === null || next === me) && (
        <button className="button quiet wide" type="button" aria-pressed={straddler !== null} onClick={() => control.send({ type: "straddle", player: next, on: straddler === null })}>
          {me === null ? t(straddler ? "straddle.offFor" : "straddle.onFor", { name: name(next), amount: 2 * state.blinds.bigBlind }) : t(straddler ? "straddle.off" : "straddle.on", { amount: 2 * state.blinds.bigBlind })}
        </button>
      )}
      {mayRabbit && me !== null && cards?.fair.order.includes(me) && (
        <button className="button quiet wide" type="button" onClick={() => control.send({ type: "rabbit" })}>
          {t("rabbit.ask")}
        </button>
      )}
    </>
  );
}

export function RunTwice({ control }: { control: GameControl }) {
  const t = useText();
  const { state, offer, mode, chosen } = control.game;
  if (!canRunTwice(state) || offer || chosen.length > 0) return null;
  return (
    <button className="button quiet wide" type="button" onClick={() => control.send({ type: "runTwice" })}>
      {t(mode === "real-cards-one-phone" ? "twice.agreed" : "twice.ask")}
    </button>
  );
}

/** Level, blinds and the time left, in a tournament. */
export function ClockLine({ control }: { control: GameControl }) {
  const t = useText();
  const { clock, state } = control.game;
  const now = useTableClock(control);
  if (!clock) return null;
  const left = clock.nextAt === null ? null : Math.max(0, Math.ceil((clock.nextAt - now) / 1000));
  const time = left === null ? "" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <p className="clock-line">
      {t("clock.level", { level: clock.level, small: state.blinds.smallBlind, big: state.blinds.bigBlind })} {left !== null && (left > 0 ? t("clock.next", { time }) : t("clock.now"))}
    </p>
  );
}

export function ThrowSheet({ control, at, onClose }: { control: GameControl; at: string; onClose: () => void }) {
  const t = useText();
  return (
    <Sheet title={t("throw.title", { name: control.game.names[at]!.realName })} onClose={onClose}>
      <div className="throw-list">
        {THROWS.map((what) => (
          <button
            key={what}
            type="button"
            onClick={() => {
              void control.send({ type: "throw", at, what });
              onClose();
            }}
          >
            <Throwable what={what} />
            <span>{t(`throw.${what}`)}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export interface Flying {
  key: number;
  by: string;
  at: string;
  what: Throw;
}

/** Things in the air, from one seat to another. */
export function Throws({ flying, spot }: { flying: Flying[]; spot: (id: string) => [number, number] | null }) {
  const on = useChoice("throws");
  useEffect(() => {
    if (on && flying.length > 0) {
      const timer = setTimeout(() => play("splat"), 520);
      return () => clearTimeout(timer);
    }
  }, [flying.at(-1)?.key, on]);
  if (!on) return null;
  return (
    <div className="throws" aria-hidden="true">
      {flying.map((f) => {
        const from = spot(f.by) ?? [50, 50];
        const to = spot(f.at);
        if (!to) return null;
        return (
          <span key={f.key} className="flying" style={{ "--x0": `${from[0]}%`, "--y0": `${from[1]}%`, "--x1": `${to[0]}%`, "--y1": `${to[1]}%` } as React.CSSProperties}>
            <Throwable what={f.what} />
          </span>
        );
      })}
    </div>
  );
}

