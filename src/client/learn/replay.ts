/** Turns the record of a finished hand back into pictures of the table, one per move. */
import type { GameState, Seat } from "../../engine/types";
import type { GameView, HandRecord, LogEvent, PlayerName } from "../../shared/games";

export interface Frame {
  view: GameView;
  /** What just happened. */
  events: LogEvent[];
}

/** Things that happen at the same moment and belong in one picture. */
const JOINED = new Set<LogEvent["type"]>(["ante", "smallBlind", "bigBlind", "lateBlind", "straddle", "bombPot", "street", "board", "returned"]);

export function framesOf(hand: HandRecord, names: Record<string, PlayerName>): Frame[] {
  const seats: Seat[] = hand.seats.map(({ id, stack, boughtIn }) => ({ id, stack, boughtIn, waitingRebuy: 0, sittingOut: false, away: false, left: false, missedHand: false, dealtIn: hand.dealt.includes(id), folded: false, bet: 0, inPot: 0, acted: false }));
  const state: GameState = {
    buyIn: 0,
    blinds: { smallBlind: 0, bigBlind: 0, ante: 0 },
    seats,
    button: hand.button,
    handNumber: hand.number,
    extras: { straddles: false, straddler: null, bomb: 0, bounty: 0 },
    tournament: null,
    phase: "betting",
    hand: { number: hand.number, button: hand.button, smallBlind: "", bigBlind: "", minBet: 0, street: "preflop", currentBet: 0, minRaise: 0, toAct: null, riverAggressor: null, pots: [], cardsToCome: 0, players: [], bomb: false, twice: false, bountyTaken: false },
  };
  const cards = hand.cards && { fair: hand.cards.fair, board: [] as typeof hand.cards.board, board2: [] as typeof hand.cards.board, rabbit: [] as typeof hand.cards.board, shown: {} as typeof hand.cards.shown, mine: null };
  const find = (id: string) => seats.find((s) => s.id === id);
  const putIn = (id: string, amount: number, isBet: boolean) => {
    const seat = find(id);
    if (!seat) return;
    seat.stack -= amount;
    seat.inPot += amount;
    if (isBet) seat.bet += amount;
  };

  const frames: Frame[] = [];
  let waiting: LogEvent[] = [];
  const picture = () => {
    const view = structuredClone({ mode: hand.mode, code: null, version: 0, turn: 0, startedAt: hand.at, state, undoSteps: 0, operatorId: "", turnSince: 0, gone: {}, paused: false, vote: null, chosen: [], disagreed: false, voice: false, offer: null, clock: null, mayRabbit: false, seal: null, cards, now: hand.at, id: "" });
    frames.push({ view: { ...view, names }, events: waiting });
    waiting = [];
  };

  hand.events.forEach((e, i) => {
    switch (e.type) {
      case "ante":
        putIn(e.player, e.amount, false);
        break;
      case "smallBlind":
      case "bigBlind":
      case "lateBlind":
      case "straddle":
      case "call":
        putIn(e.player, e.amount - (e.type === "straddle" ? (find(e.player)?.bet ?? 0) : 0), true); // a straddle counts a late blind already there
        break;
      case "bet":
      case "raise":
        putIn(e.player, e.amount - (find(e.player)?.bet ?? 0), true); // the amount is the total for this street
        break;
      case "fold":
        if (find(e.player)) find(e.player)!.folded = true;
        break;
      case "street":
        state.hand!.street = e.street;
        for (const s of seats) s.bet = 0;
        break;
      case "returned":
        putIn(e.player, -e.amount, false);
        if (find(e.player)) find(e.player)!.bet = Math.max(0, find(e.player)!.bet - e.amount);
        break;
      case "board":
        if (cards) cards.board = hand.cards!.board.slice(0, cards.board.length + e.cards.length);
        break;
      case "board2":
        if (cards) cards.board2 = hand.cards!.board2.slice(0, cards.board2.length + e.cards.length);
        break;
      case "rabbit":
        if (cards) cards.rabbit = hand.cards!.rabbit;
        break;
      case "bounty":
        if (find(e.player)) find(e.player)!.stack += e.amount;
        if (find(e.from)) find(e.from)!.stack -= e.amount;
        break;
      case "show":
        if (cards && hand.cards!.shown[e.player]) cards.shown[e.player] = hand.cards!.shown[e.player]!;
        break;
      case "won":
        for (const s of seats) s.bet = 0;
        if (find(e.player)) find(e.player)!.stack += e.amount;
        takeFromPot(seats, e.amount);
        break;
      case "dealt":
      case "check":
      case "bombPot":
        break;
      default:
        return; // rebuys, votes and the like are not part of the hand
    }
    if (state.hand) state.hand.toAct = "player" in e && ["call", "bet", "raise", "fold", "check"].includes(e.type) ? e.player : null;
    waiting.push(e);
    const next = hand.events[i + 1];
    if (!next || !JOINED.has(next.type)) picture();
  });
  if (waiting.length > 0) picture();
  return frames;
}

/** Only the total in the middle matters here, so it comes off whoever still has chips there. */
function takeFromPot(seats: Seat[], amount: number): void {
  for (const s of seats) {
    const part = Math.min(s.inPot, amount);
    s.inPot -= part;
    amount -= part;
  }
}
