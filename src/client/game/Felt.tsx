import type { CSSProperties } from "react";
import { potTotal, readyPlayers } from "../../engine/engine";
import type { GameState, Seat, Street } from "../../engine/types";
import type { GameView } from "../../shared/games";
import { Back, Face } from "../art/Cards";
import { chips, useText, type TextKey } from "../i18n";
import { useChances } from "./Dealt";

/** Seat places as [left %, top %], clockwise from the bottom of the table. */
const LEFT = { 1: [50], 2: [72, 28], 3: [76, 50, 24] } as const;
function places(n: number): [number, number][] {
  if (n === 1) return [[50, 100]];
  const side = LEFT[n <= 4 ? 1 : n <= 7 ? 2 : 3];
  const top = n - 1 - side.length * 2;
  const left = n === 2 ? [] : side.map((y): [number, number] => [0, n === 3 ? 30 : y]);
  const right = [...left].reverse().map(([, y]): [number, number] => [100, y]);
  const across: [number, number][] = n === 2 || top === 1 ? [[50, 0]] : top === 2 ? [[24, 0], [76, 0]] : [];
  return [[50, 100], ...left, ...across, ...right];
}

const BOARD: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

/** With own phones, the player holding the phone sits at the bottom. */
export function Felt({ game, me }: { game: GameView; me?: string }) {
  const t = useText();
  const { state, names } = game;
  const hand = state.hand;
  const spots = places(state.seats.length);
  const chances = useChances(game);
  const first = Math.max(0, state.seats.findIndex((s) => s.id === me));
  const live = state.phase === "betting" || state.phase === "showdown";
  const dealt = live ? BOARD[hand!.street] : 0;
  const pots = state.phase === "showdown" ? hand!.pots : [];
  return (
    <section className="table" aria-label={t("game.table")}>
      <div className="table-top">
        <div className="middle">
          <span className="middle-label">{t("game.pot")}</span>
          <span className="middle-pot">{chips(potTotal(state))}</span>
          {game.cards ? (
            <span className="board">
              {[0, 1, 2, 3, 4].map((i) => {
                const seen = game.cards!.board[i];
                return seen ? <Face key={i} card={seen.card} /> : <span key={i} className="slot" />;
              })}
            </span>
          ) : (
            <span className="board" role="img" aria-label={t("game.board", { count: dealt })}>
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className={i < dealt ? "slot dealt" : "slot"} />
              ))}
            </span>
          )}
          {pots.length > 1 && (
            <ul className="pot-list">
              {pots.map((pot, i) => (
                <li key={i} className={pot.shares ? "done" : undefined}>
                  {potName(t, i)} {chips(pot.amount)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <ol className="seats">
        {state.seats.map((seat, i) => {
          const [x, y] = spots[(i - first + spots.length) % spots.length]!;
          return <SeatPlate key={seat.id} seat={seat} state={state} name={names[seat.id]!.realName} style={{ "--x": x, "--y": y } as CSSProperties} low={y > 60} gone={game.gone[seat.id] !== undefined} dealt={game.cards !== null} shown={game.cards?.shown[seat.id]?.map((c) => c.card)} chance={chances[seat.id]} />;
        })}
      </ol>
    </section>
  );
}

export function potName(t: ReturnType<typeof useText>, i: number): string {
  return i === 0 ? t("pot.main") : t("pot.side", { number: i });
}

interface PlateProps {
  seat: Seat;
  state: GameState;
  name: string;
  style: CSSProperties;
  low: boolean;
  gone: boolean;
  /** The app knows the cards. */
  dealt: boolean;
  shown: string[] | undefined;
  chance: number | undefined;
}

function SeatPlate({ seat, state, name, style, low, gone, dealt, shown, chance }: PlateProps) {
  const t = useText();
  const live = state.phase === "betting" || state.phase === "showdown";
  const turn = state.hand?.toAct === seat.id;
  const out = live ? !seat.dealtIn : !readyPlayers(state).includes(seat.id);
  let note: TextKey | null = null;
  if (seat.left) note = "seat.left";
  else if (gone) note = "seat.gone";
  else if (seat.folded) note = "seat.folded";
  else if (live && seat.dealtIn && seat.stack === 0) note = "seat.allIn";
  else if (seat.away) note = "seat.away";
  else if (seat.sittingOut) note = "seat.out";
  else if (out && seat.stack === 0) note = "seat.noChips";
  else if (live && out) note = "seat.nextHand";
  const dealer = state.handNumber > 0 && (live ? state.hand!.button : state.button) === seat.id;
  return (
    <li className={["plate", turn && "turn", (out || seat.folded) && "faded", low && "low"].filter(Boolean).join(" ")} style={style} aria-current={turn || undefined}>
      <span className="plate-name">{name}</span>
      <span className="plate-stack">
        {chips(seat.stack)}
        {note && <span className="plate-note"> {t(note)}</span>}
      </span>
      {shown ? (
        <span className="plate-cards">
          {shown.map((c) => (
            <Face key={c} card={c} />
          ))}
        </span>
      ) : (
        dealt && live && seat.dealtIn && !seat.folded && (
          <span className="plate-backs" role="img" aria-label={t("seat.hasCards")}>
            <Back />
            <Back />
          </span>
        )
      )}
      {chance !== undefined && <span className="plate-chance">{t("seat.chance", { percent: Math.round(chance * 100) })}</span>}
      {seat.bet > 0 && !shown && (
        <span className="plate-bet">
          <span className="visually-hidden">{t("seat.bet")} </span>
          {chips(seat.bet)}
        </span>
      )}
      {dealer && (
        <span className="plate-dealer" role="img" aria-label={t("seat.dealer")}>
          {t("seat.dealerMark")}
        </span>
      )}
    </li>
  );
}
