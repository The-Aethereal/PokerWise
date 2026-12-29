/**
 * The rules of No-Limit Texas Hold'em. Pure: no network, storage, clock or randomness.
 * It never needs to know the cards. Whoever knows the winners sends `award`.
 */
import { buildPots, split } from "./pots";
import { RuleError, type Blinds, type Command, type GameEvent, type GameState, type Hand, type Problem, type Seat, type Street } from "./types";

export const MAX_PLAYERS = 9;
export const MAX_CHIPS = 1_000_000;
const NEXT_STREET: Record<Exclude<Street, "river">, Street> = { preflop: "flop", flop: "turn", turn: "river" };
const CARDS_TO_COME: Record<Street, number> = { preflop: 5, flop: 2, turn: 1, river: 0 };

export interface NewGame {
  /** Clockwise. */
  players: string[];
  firstDealer: string;
  buyIn: number;
  blinds: Blinds;
}

export function createGame({ players, firstDealer, buyIn, blinds }: NewGame): GameState {
  require(players.length >= 1, "need_two_players"); // the rest may still be on their way; dealing needs two
  require(players.length <= MAX_PLAYERS, "table_full");
  require(new Set(players).size === players.length, "already_seated");
  require(players.includes(firstDealer), "unknown_player");
  checkBlinds(blinds, buyIn);
  return {
    buyIn,
    blinds: { ...blinds },
    seats: players.map((id) => ({ ...emptySeat(id), stack: buyIn, boughtIn: buyIn })),
    button: firstDealer,
    handNumber: 0,
    phase: "between",
    hand: null,
  };
}

export function apply(before: GameState, command: Command): { state: GameState; events: GameEvent[] } {
  const state = structuredClone(before);
  const events: GameEvent[] = [];
  run(state, command, events);
  return { state, events };
}

/** What the player whose turn it is may do. `to` amounts are totals for this street. */
export interface Options {
  player: string;
  canCheck: boolean;
  /** Chips to add to stay in. Less than the full bet when it puts them all-in. */
  call: number;
  raise: { min: number; max: number; halfPot: number; pot: number } | null;
}

export function options(state: GameState): Options | null {
  const hand = state.hand;
  if (state.phase !== "betting" || !hand?.toAct) return null;
  const seat = find(state, hand.toAct);
  const owed = Math.max(0, target(state, seat) - seat.bet);
  const max = seat.bet + seat.stack;
  // Someone who has acted may raise again only after at least one full raise.
  const reopened = !seat.acted || hand.currentBet - seat.bet >= hand.minRaise;
  let raise: Options["raise"] = null;
  if (reopened && max > hand.currentBet && live(state).some((s) => s !== seat && s.stack > 0)) {
    const min = Math.min(max, hand.currentBet + hand.minRaise);
    const potAfterCall = potTotal(state) + owed;
    const sized = (part: number) => Math.min(max, Math.max(min, hand.currentBet + Math.floor(potAfterCall * part)));
    raise = { min, max, halfPot: sized(0.5), pot: sized(1) };
  }
  return { player: seat.id, canCheck: owed === 0, call: Math.min(owed, seat.stack), raise };
}

/** Chips in the middle, including bets on this street. */
export function potTotal(state: GameState): number {
  if (state.phase === "betting") return state.seats.reduce((sum, s) => sum + s.inPot, 0);
  if (state.phase === "showdown") return state.hand!.pots.reduce((sum, p) => sum + (p.shares ? 0 : p.amount), 0);
  return 0;
}

/** At showdown: the last player to bet the river, or the first one left of the button. */
export function showsFirst(state: GameState): string | null {
  if (state.phase !== "showdown") return null;
  return state.hand!.riverAggressor ?? clockwise(state, state.hand!.button).find((s) => isLive(s))!.id;
}

/** Players who will be dealt into the next hand. */
export function readyPlayers(state: GameState): string[] {
  return state.seats.filter(isReady).map((s) => s.id);
}

export function nextDealer(state: GameState): string | null {
  if (state.handNumber === 0 && isReady(find(state, state.button))) return state.button;
  return clockwise(state, state.button).find(isReady)?.id ?? null;
}

/** Everyone in the next hand, in the order cards are dealt: from the left of the next dealer. */
export function dealingOrder(state: GameState): string[] {
  const dealer = nextDealer(state);
  return dealer ? clockwise(state, dealer).filter(isReady).map((s) => s.id) : [];
}

function run(state: GameState, command: Command, events: GameEvent[]): void {
  require(state.phase !== "ended", "not_now");
  switch (command.type) {
    case "deal":
      return deal(state, events);
    case "fold":
    case "check":
    case "call":
    case "raise":
      return act(state, command, events);
    case "award":
      return award(state, command.pot, command.winners, events);
    case "rebuy": {
      const seat = find(state, command.player);
      require(!seat.left, "not_now");
      require(isAmount(command.amount) && command.amount <= state.buyIn, "bad_amount");
      if (state.phase !== "between" && isLive(seat)) {
        // One waiting request at a time, so the limit per rebuy cannot be passed by asking twice.
        require(seat.waitingRebuy === 0, "not_now");
        seat.waitingRebuy = command.amount;
        events.push({ type: "rebuyWaiting", player: seat.id, amount: command.amount });
      } else {
        addChips(seat, command.amount, events);
      }
      return;
    }
    case "sitOut":
    case "sitIn": {
      const seat = find(state, command.player);
      const out = command.type === "sitOut";
      require(seat.sittingOut !== out && !seat.left, "not_now");
      if (!out) seat.away = false;
      seat.sittingOut = out; // Takes effect from the next hand.
      events.push({ type: command.type, player: seat.id });
      return;
    }
    case "away":
    case "leave": {
      const seat = find(state, command.player);
      require(command.type === "leave" ? !seat.left : !seat.away, "not_now");
      seat.away = true;
      seat.sittingOut = true; // from the next hand
      if (command.type === "leave") seat.left = true;
      events.push({ type: command.type, player: seat.id });
      actForAway(state, events);
      return;
    }
    case "back": {
      const seat = find(state, command.player);
      require(seat.away && !seat.left, "not_now");
      seat.away = false;
      seat.sittingOut = false;
      events.push({ type: "back", player: seat.id });
      return;
    }
    case "unseat": {
      require(state.handNumber === 0 && state.seats.length > 1, "not_now");
      const i = state.seats.indexOf(find(state, command.player));
      state.seats.splice(i, 1);
      if (state.button === command.player) state.button = state.seats[i % state.seats.length]!.id;
      events.push({ type: "unseat", player: command.player });
      return;
    }
    case "order": {
      require(state.handNumber === 0, "not_now");
      require(command.players.length === state.seats.length && new Set(command.players).size === state.seats.length, "unknown_player");
      state.seats = command.players.map((id) => find(state, id));
      state.button = find(state, command.firstDealer).id;
      events.push({ type: "order" });
      return;
    }
    case "blinds":
      checkBlinds(command.blinds, state.buyIn);
      state.blinds = { ...command.blinds };
      events.push({ type: "blinds", ...state.blinds });
      return;
    case "join": {
      require(!state.seats.some((s) => s.id === command.player), "already_seated");
      require(state.seats.length < MAX_PLAYERS, "table_full");
      const seat = { ...emptySeat(command.player), stack: state.buyIn, boughtIn: state.buyIn, missedHand: state.handNumber > 0 };
      state.seats.splice(state.seats.indexOf(find(state, command.after)) + 1, 0, seat);
      events.push({ type: "join", player: seat.id });
      return;
    }
    case "end":
      require(state.phase === "between", "not_now");
      state.phase = "ended";
      events.push({ type: "end" });
  }
}

function deal(state: GameState, events: GameEvent[]): void {
  require(state.phase === "between", "not_now");
  require(readyPlayers(state).length >= 2, "need_two_players");
  state.button = nextDealer(state)!;
  state.handNumber += 1;

  const owesBlind = new Set<string>();
  for (const seat of state.seats) {
    seat.dealtIn = isReady(seat);
    if (seat.dealtIn && seat.missedHand) owesBlind.add(seat.id);
    seat.missedHand = !seat.dealtIn;
  }
  const order = clockwise(state, state.button).filter((s) => s.dealtIn); // ends with the button
  const headsUp = order.length === 2;
  const small = headsUp ? order[1]! : order[0]!;
  const big = headsUp ? order[0]! : order[1]!;
  const { smallBlind, bigBlind, ante } = state.blinds;
  state.phase = "betting";
  state.hand = {
    number: state.handNumber,
    button: state.button,
    smallBlind: small.id,
    bigBlind: big.id,
    minBet: bigBlind,
    street: "preflop",
    currentBet: bigBlind,
    minRaise: bigBlind,
    toAct: null,
    riverAggressor: null,
    pots: [],
    cardsToCome: 0,
  };
  events.push({ type: "dealt", hand: state.handNumber, player: state.button });

  for (const seat of order) {
    const amount = Math.min(ante, seat.stack);
    if (amount === 0) continue;
    seat.stack -= amount;
    seat.inPot += amount;
    events.push({ type: "ante", player: seat.id, amount });
  }
  for (const seat of order) {
    const kind = seat === big ? "bigBlind" : owesBlind.has(seat.id) ? "lateBlind" : seat === small ? "smallBlind" : null;
    if (!kind) continue;
    const amount = putIn(seat, kind === "smallBlind" ? smallBlind : bigBlind);
    if (amount > 0) events.push({ type: kind, player: seat.id, amount });
  }
  advance(state, big.id, events);
}

function act(state: GameState, command: Extract<Command, { type: "fold" | "check" | "call" | "raise" }>, events: GameEvent[]): void {
  const can = options(state);
  require(can, "not_now");
  require(can.player === command.player, "not_your_turn");
  const hand = state.hand!;
  const seat = find(state, command.player);
  switch (command.type) {
    case "fold":
      seat.folded = true;
      events.push({ type: "fold", player: seat.id });
      break;
    case "check":
      require(can.canCheck, "cannot_check");
      events.push({ type: "check", player: seat.id });
      break;
    case "call":
      require(can.call > 0, "nothing_to_call");
      putIn(seat, can.call);
      events.push({ type: "call", player: seat.id, amount: can.call, allIn: seat.stack === 0 });
      break;
    case "raise": {
      require(can.raise, "cannot_raise");
      require(isAmount(command.to), "bad_amount");
      require(command.to <= can.raise.max, "not_enough_chips");
      require(command.to >= can.raise.min, "raise_too_small"); // `min` is already lowered to all-in for short stacks
      const size = command.to - hand.currentBet;
      const opening = hand.currentBet === 0;
      putIn(seat, command.to - seat.bet);
      hand.currentBet = command.to;
      if (size >= hand.minRaise) hand.minRaise = size;
      if (hand.street === "river") hand.riverAggressor = seat.id;
      events.push({ type: opening ? "bet" : "raise", player: seat.id, amount: command.to, allIn: seat.stack === 0 });
    }
  }
  seat.acted = true;
  advance(state, seat.id, events);
}

/** Finds who acts next, or moves on to the next street, showdown or the end of the hand. */
function advance(state: GameState, from: string, events: GameEvent[]): void {
  const hand = state.hand!;
  hand.toAct = null;
  if (live(state).length > 1) {
    const next = clockwise(state, from).find((s) => needsToAct(state, s));
    if (next) {
      hand.toAct = next.id;
      actForAway(state, events);
      return;
    }
  }

  returnUncalled(state, events);
  const players = live(state);
  if (players.length > 1 && hand.street !== "river" && players.filter((s) => s.stack > 0).length > 1) {
    for (const seat of state.seats) {
      seat.bet = 0;
      seat.acted = false;
    }
    hand.street = NEXT_STREET[hand.street];
    hand.currentBet = 0;
    hand.minRaise = hand.minBet;
    events.push({ type: "street", street: hand.street });
    advance(state, hand.button, events);
    return;
  }

  hand.pots = buildPots(state.seats);
  hand.cardsToCome = players.length > 1 ? CARDS_TO_COME[hand.street] : 0;
  state.phase = "showdown";
  // With one possible winner there is nothing to decide.
  hand.pots.forEach((pot, i) => pot.eligible.length === 1 && give(state, i, pot.eligible, events));
  finishIfAwarded(state, events);
}

/** Someone who is away must not hold up the game. Each call moves the hand on, so this ends. */
function actForAway(state: GameState, events: GameEvent[]): void {
  const can = options(state);
  if (can && find(state, can.player).away) act(state, { type: can.canCheck ? "check" : "fold", player: can.player }, events);
}

/** Players who still have to say who won. Nobody waits for someone who is away. */
export function contenders(state: GameState): string[] {
  return state.phase === "showdown" ? live(state).filter((s) => !s.away).map((s) => s.id) : [];
}

function needsToAct(state: GameState, seat: Seat): boolean {
  if (!isLive(seat) || seat.stack === 0) return false;
  if (seat.bet < target(state, seat)) return true;
  return !seat.acted && live(state).some((s) => s !== seat && s.stack > 0);
}

/** The bet to match. When everyone else is all-in, that is only the most any of them put in. */
function target(state: GameState, seat: Seat): number {
  const others = live(state).filter((s) => s !== seat);
  return others.some((s) => s.stack > 0) ? state.hand!.currentBet : Math.max(...others.map((s) => s.bet));
}

function returnUncalled(state: GameState, events: GameEvent[]): void {
  const [top, second] = state.seats.filter((s) => s.dealtIn).sort((a, b) => b.inPot - a.inPot);
  const extra = top!.inPot - second!.inPot;
  if (extra === 0 || top!.folded) return;
  top!.inPot -= extra;
  top!.bet = Math.max(0, top!.bet - extra); // part of it can be an ante, which is not a bet
  top!.stack += extra;
  events.push({ type: "returned", player: top!.id, amount: extra });
}

function award(state: GameState, index: number, winners: string[], events: GameEvent[]): void {
  require(state.phase === "showdown", "not_now");
  const pots = state.hand!.pots;
  require(index === pots.findIndex((p) => !p.shares), "wrong_pot");
  require(winners.length > 0 && new Set(winners).size === winners.length, "not_eligible");
  require(winners.every((id) => pots[index]!.eligible.includes(id)), "not_eligible");
  give(state, index, winners, events);
  finishIfAwarded(state, events);
}

function give(state: GameState, index: number, winners: string[], events: GameEvent[]): void {
  const pot = state.hand!.pots[index]!;
  pot.shares = split(pot.amount, winners, clockwise(state, state.hand!.button).map((s) => s.id));
  for (const { id, amount } of pot.shares) {
    find(state, id).stack += amount;
    if (amount > 0) events.push({ type: "won", player: id, amount, pot: index, chop: winners.length > 1 });
  }
}

function finishIfAwarded(state: GameState, events: GameEvent[]): void {
  if (state.hand!.pots.some((p) => !p.shares)) return;
  state.phase = "between";
  for (const seat of state.seats) {
    Object.assign(seat, { dealtIn: false, folded: false, bet: 0, inPot: 0, acted: false });
    if (seat.waitingRebuy > 0) {
      const amount = seat.waitingRebuy;
      seat.waitingRebuy = 0;
      addChips(seat, amount, events);
    }
  }
}

function addChips(seat: Seat, amount: number, events: GameEvent[]): void {
  seat.stack += amount;
  seat.boughtIn += amount;
  events.push({ type: "rebuy", player: seat.id, amount });
}

/** Moves up to `amount` chips from the stack to the bet. Returns how many moved. */
function putIn(seat: Seat, amount: number): number {
  const chips = Math.min(amount, seat.stack);
  seat.stack -= chips;
  seat.bet += chips;
  seat.inPot += chips;
  return chips;
}

/** Everyone, starting on the left of `id` and ending with `id`. */
function clockwise(state: GameState, id: string): Seat[] {
  const i = state.seats.indexOf(find(state, id)) + 1;
  return [...state.seats.slice(i), ...state.seats.slice(0, i)];
}

function find(state: GameState, id: string): Seat {
  const seat = state.seats.find((s) => s.id === id);
  require(seat, "unknown_player");
  return seat;
}

const isLive = (seat: Seat) => seat.dealtIn && !seat.folded;
const isReady = (seat: Seat) => !seat.sittingOut && seat.stack > 0;
const live = (state: GameState) => state.seats.filter(isLive);
const isAmount = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= MAX_CHIPS;

function checkBlinds({ smallBlind, bigBlind, ante }: Blinds, buyIn: number): void {
  const fine = isAmount(buyIn) && isAmount(smallBlind) && isAmount(bigBlind) && (ante === 0 || isAmount(ante));
  require(fine && smallBlind <= bigBlind && bigBlind <= buyIn && ante <= bigBlind, "bad_amount");
}

function emptySeat(id: string): Seat {
  return { id, stack: 0, boughtIn: 0, waitingRebuy: 0, sittingOut: false, away: false, left: false, missedHand: false, dealtIn: false, folded: false, bet: 0, inPot: 0, acted: false };
}

function require(condition: unknown, problem: Problem): asserts condition {
  if (!condition) throw new RuleError(problem);
}

export type { Hand };
