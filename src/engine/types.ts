import type { Bust } from "./tournament";

/** All amounts are whole chips. */
export interface Blinds {
  smallBlind: number;
  bigBlind: number;
  ante: number;
}

export interface Seat {
  id: string;
  stack: number;
  /** Everything this player has bought, including the first buy-in. */
  boughtIn: number;
  /** A rebuy asked for during a live hand. It joins the stack when the hand ends. */
  waitingRebuy: number;
  sittingOut: boolean;
  /** Not responding. Checks when that is free, otherwise folds, until they return. */
  away: boolean;
  /** Gone for good. Their chips stay here for the final count. */
  left: boolean;
  /** Was not dealt into an earlier hand, so posts a big blind on coming in. */
  missedHand: boolean;
  dealtIn: boolean;
  folded: boolean;
  /** Put in on this street. */
  bet: number;
  /** Put in during the whole hand, including antes and `bet`. */
  inPot: number;
  acted: boolean;
}

export type Street = "preflop" | "flop" | "turn" | "river";

export interface Share {
  id: string;
  amount: number;
}

export interface Pot {
  amount: number;
  /** In seat order. Only these players can win it. */
  eligible: string[];
  /** Who received it, once it is awarded. */
  shares: Share[] | null;
  /** Which board decides it, when the rest of the board is dealt twice. */
  board?: 1 | 2;
}

export interface Hand {
  number: number;
  button: string;
  smallBlind: string;
  bigBlind: string;
  /** The big blind when this hand was dealt. Later changes apply from the next hand. */
  minBet: number;
  street: Street;
  currentBet: number;
  /** Size of the last full bet or raise. */
  minRaise: number;
  toAct: string | null;
  riverAggressor: string | null;
  /** Filled in when the betting is over. */
  pots: Pot[];
  /** Community cards still to be dealt when the betting ended early. */
  cardsToCome: number;
  /** Everyone dealt in, with their chips before the hand. */
  players: { id: string; had: number }[];
  bomb: boolean;
  twice: boolean;
  /** The 7-2 bounty of this hand has been collected. */
  bountyTaken: boolean;
}

/** Agreed or chosen additions to the usual rules. Zero and false mean off. */
export interface Extras {
  /** Whether the player after the big blind may straddle at all. */
  straddles: boolean;
  /** Who straddles the next hand. */
  straddler: string | null;
  /** Everyone's ante if the next hand is a bomb pot. */
  bomb: number;
  /** What each player gives someone who wins with seven-two. Stays on until turned off. */
  bounty: number;
}

export interface Tournament {
  rebuys: boolean;
  /** Who is out, in the order it happened. */
  busts: Bust[];
}

export interface GameState {
  buyIn: number;
  blinds: Blinds;
  /** Clockwise. Players are never removed, so nobody's chips can be forgotten. */
  seats: Seat[];
  button: string;
  handNumber: number;
  extras: Extras;
  /** Null in ordinary games. */
  tournament: Tournament | null;
  phase: "between" | "betting" | "showdown" | "ended";
  /** The current hand, or the one just finished. */
  hand: Hand | null;
}

export type Command =
  | { type: "deal" }
  | { type: "fold"; player: string }
  | { type: "check"; player: string }
  | { type: "call"; player: string }
  /** `to` is the player's total bet on this street. A first bet is a raise from zero. */
  | { type: "raise"; player: string; to: number }
  /** Pots are awarded one at a time, main pot first. Several winners chop it. */
  | { type: "award"; pot: number; winners: string[] }
  | { type: "rebuy"; player: string; amount: number }
  | { type: "sitOut"; player: string }
  | { type: "sitIn"; player: string }
  | { type: "blinds"; blinds: Blinds }
  | { type: "away" | "back" | "leave"; player: string }
  /** Before the first hand only: takes someone away again, or changes the seat order. */
  | { type: "unseat"; player: string }
  | { type: "order"; players: string[]; firstDealer: string }
  /** `after` is the player on the newcomer's right-hand side, one seat earlier. */
  | { type: "join"; player: string; after: string }
  /** The next player after the big blind doubles it before seeing any card, or thinks again. */
  | { type: "straddle"; player: string; on: boolean }
  /** Zero calls it off. */
  | { type: "bomb"; amount: number }
  | { type: "bounty"; amount: number }
  | { type: "claimBounty"; player: string }
  | { type: "runTwice" }
  | { type: "end" };

export type GameEvent =
  | { type: "dealt"; hand: number; player: string }
  | { type: "ante" | "smallBlind" | "bigBlind" | "lateBlind"; player: string; amount: number }
  | { type: "fold" | "check"; player: string }
  | { type: "call" | "bet" | "raise"; player: string; amount: number; allIn: boolean }
  | { type: "street"; street: Street }
  | { type: "returned"; player: string; amount: number }
  | { type: "won"; player: string; amount: number; pot: number; chop: boolean }
  | { type: "rebuy"; player: string; amount: number }
  | { type: "rebuyWaiting"; player: string; amount: number }
  | { type: "sitOut" | "sitIn" | "join" | "away" | "back" | "leave" | "unseat"; player: string }
  | { type: "order" }
  | { type: "blinds"; smallBlind: number; bigBlind: number; ante: number }
  | { type: "straddle"; player: string; amount: number }
  | { type: "straddleOff"; player: string }
  | { type: "bombSet" | "bountySet"; amount: number }
  | { type: "bombPot"; amount: number }
  | { type: "bounty"; player: string; from: string; amount: number }
  | { type: "runTwice" }
  | { type: "bust"; player: string }
  | { type: "prize"; player: string; amount: number }
  | { type: "end" };

export type Problem =
  | "not_now"
  | "not_your_turn"
  | "cannot_check"
  | "nothing_to_call"
  | "cannot_raise"
  | "raise_too_small"
  | "not_enough_chips"
  | "bad_amount"
  | "need_two_players"
  | "wrong_pot"
  | "not_eligible"
  | "unknown_player"
  | "already_seated"
  | "table_full";

/** The rules refused a command. The state is unchanged. */
export class RuleError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}
