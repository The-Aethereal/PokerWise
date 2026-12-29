/**
 * The rules of No-Limit Texas Hold'em. Pure: no network, storage, clock or randomness.
 * It never needs to know the cards. Whoever knows the winners sends `award`.
 */
import { buildPots, split } from "./pots";
import { payOut, prizesFor, ranking } from "./tournament";
import { RuleError, type Blinds, type Command, type GameEvent, type GameState, type Hand, type Pot, type Problem, type Seat, type Street } from "./types";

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
  straddles?: boolean;
  tournament?: { rebuys: boolean } | null;
}

export function createGame({ players, firstDealer, buyIn, blinds, straddles, tournament }: NewGame): GameState {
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
    extras: { straddles: straddles ?? false, straddler: null, bomb: 0, bounty: 0 },
    tournament: tournament ? { rebuys: tournament.rebuys, busts: [] } : null,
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
  return state.seats.filter((s) => isReady(state, s)).map((s) => s.id);
}

export function nextDealer(state: GameState): string | null {
  if (state.handNumber === 0 && isReady(state, find(state, state.button))) return state.button;
  return clockwise(state, state.button).find((s) => isReady(state, s))?.id ?? null;
}

/** Everyone in the next hand, in the order cards are dealt: from the left of the next dealer. */
export function dealingOrder(state: GameState): string[] {
  const dealer = nextDealer(state);
  return dealer ? clockwise(state, dealer).filter((s) => isReady(state, s)).map((s) => s.id) : [];
}

/** The one player who may straddle the next hand: the first after the big blind. */
export function mayStraddle(state: GameState): string | null {
  const order = dealingOrder(state);
  const { straddles, bomb } = state.extras;
  if (!straddles || state.tournament || bomb > 0 || state.phase !== "between" || order.length < 3) return null;
  const seat = find(state, order[2]!);
  return seat.stack >= 2 * state.blinds.bigBlind ? seat.id : null;
}

/** Whether the rest of the board can still be dealt twice. */
export const canRunTwice = ({ phase, hand }: GameState) => phase === "showdown" && hand!.cardsToCome > 0 && !hand!.twice && hand!.pots.filter((p) => p.eligible.length > 1).every((p) => !p.shares);

/** Who may claim the bounty for the hand just finished: anyone who won part of it. */
export function bountyWinners({ phase, hand, extras }: GameState): string[] {
  if (phase !== "between" || !hand || hand.bountyTaken || extras.bounty === 0) return [];
  return [...new Set(hand.pots.flatMap((p) => p.shares ?? []).filter((s) => s.amount > 0).map((s) => s.id))];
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
      if (state.tournament) {
        // Only for someone who is out, and only where the host allowed it.
        require(state.tournament.rebuys && state.phase === "between" && seat.stack === 0 && command.amount === state.buyIn, "not_now");
        state.tournament.busts = state.tournament.busts.filter((b) => b.id !== seat.id);
      }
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
      require(seat.sittingOut !== out && !seat.left && !state.tournament, "not_now");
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
      checkBlinds(command.blinds, state.tournament ? MAX_CHIPS : state.buyIn); // tournament blinds outgrow the buy-in
      state.blinds = { ...command.blinds };
      events.push({ type: "blinds", ...state.blinds });
      return;
    case "straddle": {
      const { extras } = state;
      if (command.on) {
        require(mayStraddle(state) === command.player && extras.straddler === null, "not_now");
        extras.straddler = command.player;
        events.push({ type: "straddle", player: command.player, amount: 2 * state.blinds.bigBlind });
      } else {
        require(state.phase === "between" && extras.straddler === command.player, "not_now");
        extras.straddler = null;
        events.push({ type: "straddleOff", player: command.player });
      }
      return;
    }
    case "bomb":
    case "bounty": {
      require(state.phase === "between" && !state.tournament, "not_now");
      require(command.amount === 0 || (isAmount(command.amount) && command.amount <= state.buyIn), "bad_amount");
      require(state.extras[command.type] !== command.amount, "not_now");
      state.extras[command.type] = command.amount;
      if (command.type === "bomb") state.extras.straddler = null;
      events.push({ type: command.type === "bomb" ? "bombSet" : "bountySet", amount: command.amount });
      return;
    }
    case "claimBounty":
      return collectBounty(state, command.player, events);
    case "runTwice": {
      require(canRunTwice(state), "not_now");
      const hand = state.hand!;
      hand.twice = true;
      // Each board decides half of every pot. An odd chip belongs to the first.
      hand.pots = hand.pots.flatMap((pot): Pot[] => {
        if (pot.shares) return [pot];
        const second = Math.floor(pot.amount / 2);
        const halves: Pot[] = [{ ...pot, amount: pot.amount - second, board: 1 }];
        if (second > 0) halves.push({ ...pot, amount: second, board: 2 });
        return halves;
      });
      events.push({ type: "runTwice" });
      return;
    }
    case "join": {
      require(!state.tournament || state.handNumber === 0, "not_now");
      require(!state.seats.some((s) => s.id === command.player), "already_seated");
      require(state.seats.length < MAX_PLAYERS, "table_full");
      const seat = { ...emptySeat(command.player), stack: state.buyIn, boughtIn: state.buyIn, missedHand: state.handNumber > 0 };
      state.seats.splice(state.seats.indexOf(find(state, command.after)) + 1, 0, seat);
      events.push({ type: "join", player: seat.id });
      return;
    }
    case "end":
      require(state.phase === "between", "not_now");
      if (state.tournament && state.handNumber > 0) givePrizes(state, events);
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
    seat.dealtIn = isReady(state, seat);
    if (seat.dealtIn && seat.missedHand) owesBlind.add(seat.id);
    seat.missedHand = !seat.dealtIn;
  }
  const order = clockwise(state, state.button).filter((s) => s.dealtIn); // ends with the button
  const headsUp = order.length === 2;
  const small = headsUp ? order[1]! : order[0]!;
  const big = headsUp ? order[0]! : order[1]!;
  const { smallBlind, bigBlind } = state.blinds;
  const { bomb } = state.extras;
  const ante = bomb || state.blinds.ante;
  const straddler = headsUp || bomb ? undefined : order.find((s, i) => i === 2 && s.id === state.extras.straddler && s.stack - ante >= 2 * bigBlind);
  state.extras.straddler = null;
  state.extras.bomb = 0;
  const players = order.map((s) => ({ id: s.id, had: s.stack }));
  state.phase = "betting";
  state.hand = {
    number: state.handNumber,
    button: state.button,
    smallBlind: small.id,
    bigBlind: big.id,
    minBet: bigBlind,
    street: bomb ? "flop" : "preflop",
    currentBet: bomb ? 0 : straddler ? 2 * bigBlind : bigBlind,
    minRaise: straddler ? 2 * bigBlind : bigBlind,
    toAct: null,
    riverAggressor: null,
    pots: [],
    cardsToCome: 0,
    players,
    bomb: bomb > 0,
    twice: false,
    bountyTaken: false,
  };
  events.push({ type: "dealt", hand: state.handNumber, player: state.button });

  if (bomb) events.push({ type: "bombPot", amount: bomb });
  for (const seat of order) {
    const amount = Math.min(ante, seat.stack);
    if (amount === 0) continue;
    seat.stack -= amount;
    seat.inPot += amount;
    events.push({ type: "ante", player: seat.id, amount });
  }
  if (bomb) {
    events.push({ type: "street", street: "flop" });
    advance(state, state.button, events);
    return;
  }
  for (const seat of order) {
    const kind = seat === big ? "bigBlind" : owesBlind.has(seat.id) ? "lateBlind" : seat === small ? "smallBlind" : null;
    if (!kind) continue;
    const amount = putIn(seat, kind === "smallBlind" ? smallBlind : bigBlind);
    if (amount > 0) events.push({ type: kind, player: seat.id, amount });
  }
  if (straddler) {
    const posted = straddler.bet; // a late blind may already lie there
    events.push({ type: "straddle", player: straddler.id, amount: posted + putIn(straddler, 2 * bigBlind - posted) });
  }
  advance(state, (straddler ?? big).id, events);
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

function collectBounty(state: GameState, player: string, events: GameEvent[]): void {
  require(bountyWinners(state).includes(player), "not_now");
  const hand = state.hand!;
  hand.bountyTaken = true;
  const winner = find(state, player);
  for (const { id } of hand.players) {
    const seat = state.seats.find((s) => s.id === id);
    if (!seat || seat === winner) continue;
    const amount = Math.min(state.extras.bounty, seat.stack);
    if (amount === 0) continue;
    seat.stack -= amount;
    winner.stack += amount;
    events.push({ type: "bounty", player, from: id, amount });
  }
}

/** Turns the final standing into prizes. The chips handed out are exactly the chips bought. */
function givePrizes(state: GameState, events: GameEvent[]): void {
  const total = state.seats.reduce((sum, s) => sum + s.boughtIn, 0);
  const ranked = ranking(state.seats, state.tournament!.busts);
  const prizes = payOut(ranked, prizesFor(state.seats.length, total));
  for (const id of ranked.flat()) {
    find(state, id).stack = prizes[id]!;
    if (prizes[id]! > 0) events.push({ type: "prize", player: id, amount: prizes[id]! });
  }
}

function finishIfAwarded(state: GameState, events: GameEvent[]): void {
  if (state.hand!.pots.some((p) => !p.shares)) return;
  state.phase = "between";
  if (state.tournament) {
    for (const { id, had } of state.hand!.players) {
      if (find(state, id).stack > 0) continue;
      state.tournament.busts.push({ id, had, hand: state.handNumber });
      events.push({ type: "bust", player: id });
    }
  }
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
/** In a tournament, people who are absent still get cards and pay the blinds. */
const isReady = (state: GameState, seat: Seat) => seat.stack > 0 && (state.tournament !== null || !seat.sittingOut);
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
