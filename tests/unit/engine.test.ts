import { describe, expect, it } from "vitest";
import { apply, contenders, createGame, options, potTotal, readyPlayers, showsFirst } from "../../src/engine/engine";
import { MAX_UNDO, record, undo, type Recorded } from "../../src/engine/history";
import { buildPots } from "../../src/engine/pots";
import type { Blinds, Command, GameEvent, GameState, Pot } from "../../src/engine/types";

const BLINDS: Blinds = { smallBlind: 10, bigBlind: 20, ante: 0 };

/** A small driver: names are single letters, clockwise, and the first one deals. */
class Game {
  state: GameState;
  events: GameEvent[] = [];
  constructor(stacks: Record<string, number>, blinds = BLINDS, buyIn = 500) {
    const players = Object.keys(stacks);
    this.state = createGame({ players, firstDealer: players[0]!, buyIn, blinds });
    for (const seat of this.state.seats) seat.stack = seat.boughtIn = stacks[seat.id]!;
  }
  do(command: Command) {
    const total = bought(this.state);
    const { state, events } = apply(this.state, command);
    this.state = state;
    this.events = events;
    expect(chips(state)).toBe(bought(state));
    if (command.type !== "rebuy" && command.type !== "join" && command.type !== "unseat" && !events.some((e) => e.type === "rebuy")) expect(bought(state)).toBe(total);
    return this;
  }
  deal = () => this.do({ type: "deal" });
  /** "A fold", "B call", "C 60" (bet or raise to 60), "D check", in order. */
  play(...moves: string[]) {
    for (const move of moves) {
      const [player, what] = move.split(" ") as [string, string];
      expect(this.toAct, move).toBe(player);
      this.do(/^\d+$/.test(what) ? { type: "raise", player, to: Number(what) } : { type: what as "fold" | "check" | "call", player });
    }
    return this;
  }
  award = (pot: number, ...winners: string[]) => this.do({ type: "award", pot, winners });
  get toAct() { return this.state.hand?.toAct ?? null; }
  get options() { return options(this.state)!; }
  stack = (id: string) => this.state.seats.find((s) => s.id === id)!.stack;
  bet = (id: string) => this.state.seats.find((s) => s.id === id)!.bet;
  refuses(command: Command, problem: string) {
    const before = structuredClone(this.state);
    expect(() => apply(this.state, command)).toThrow(problem);
    expect(this.state).toEqual(before);
    return this;
  }
}
const chips = (s: GameState) => s.seats.reduce((n, x) => n + x.stack, 0) + potTotal(s);
const bought = (s: GameState) => s.seats.reduce((n, x) => n + x.boughtIn, 0);
const pots = (g: Game) => g.state.hand!.pots.map((p) => [p.amount, p.eligible.join("")]);

describe("blinds and turns", () => {
  it("heads-up: the dealer posts the small blind, acts first before the flop and last after", () => {
    const g = new Game({ A: 500, B: 500 }).deal();
    expect([g.bet("A"), g.bet("B"), g.toAct]).toEqual([10, 20, "A"]);
    g.play("A call", "B check");
    expect([g.state.hand!.street, g.toAct]).toEqual(["flop", "B"]);
    g.play("B check", "A check", "B check", "A check", "B check", "A check").award(0, "A").deal();
    expect([g.bet("B"), g.bet("A"), g.toAct]).toEqual([10, 20, "B"]);
  });

  it("three or more: blinds are left of the button and the next player starts", () => {
    const g = new Game({ A: 500, B: 500, C: 500, D: 500 }).deal();
    expect([g.bet("B"), g.bet("C"), g.toAct]).toEqual([10, 20, "D"]);
    g.play("D call", "A call", "B call", "C check");
    expect(g.toAct).toBe("B");
  });

  it("gives the big blind the option to raise", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().play("A call", "B call");
    expect(g.options).toMatchObject({ player: "C", canCheck: true, raise: { min: 40 } });
    g.play("C 60", "A call", "B call");
    expect(g.state.hand!.street).toBe("flop");
  });

  it("moves the button past players who are out, and they post nothing", () => {
    const g = new Game({ A: 500, B: 500, C: 500, D: 500 }).do({ type: "sitOut", player: "B" }).deal();
    expect([g.bet("C"), g.bet("D"), g.stack("B")]).toEqual([10, 20, 500]);
    g.play("A fold", "C fold").deal();
    expect(g.state.button).toBe("C");
  });

  it("takes antes from everyone, on top of the blinds", () => {
    const g = new Game({ A: 500, B: 500, C: 3 }, { ...BLINDS, ante: 5 }).deal();
    expect([potTotal(g.state), g.bet("B"), g.stack("C")]).toEqual([5 + 15 + 3, 10, 0]);
    expect(g.options.call).toBe(20);
  });

  it("changes blinds from the next hand only", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().do({ type: "blinds", blinds: { smallBlind: 25, bigBlind: 50, ante: 0 } });
    expect(g.options.raise!.min).toBe(40);
    g.play("A fold", "B fold").deal();
    expect([g.bet("C"), g.bet("A")]).toEqual([25, 50]);
    g.refuses({ type: "blinds", blinds: { smallBlind: 30, bigBlind: 20, ante: 0 } }, "bad_amount");
    g.refuses({ type: "blinds", blinds: { smallBlind: 0.5, bigBlind: 20, ante: 0 } }, "bad_amount");
  });
});

describe("betting", () => {
  it("needs a raise to be at least the last full bet or raise", () => {
    const g = new Game({ A: 500, B: 500, C: 500, D: 500 }).deal().play("D 70");
    expect(g.options.raise!.min).toBe(120);
    g.refuses({ type: "raise", player: "A", to: 119 }, "raise_too_small");
    g.refuses({ type: "raise", player: "A", to: 501 }, "not_enough_chips");
    g.refuses({ type: "check", player: "A" }, "cannot_check");
    g.refuses({ type: "call", player: "B" }, "not_your_turn");
    g.play("A 120");
    expect(g.options.raise!.min).toBe(170);
  });

  it("does not reopen betting after a short all-in, except for those yet to act", () => {
    const g = new Game({ A: 500, B: 130, C: 500, D: 500 }).deal().play("D 100", "A call", "B 130");
    expect(g.options).toMatchObject({ player: "C", raise: { min: 210 } }); // has not acted yet
    g.play("C call");
    expect(g.options).toEqual({ player: "D", canCheck: false, call: 30, raise: null });
    g.refuses({ type: "raise", player: "D", to: 300 }, "cannot_raise");
    g.play("D call");
    expect(g.options).toMatchObject({ player: "A", call: 30, raise: null });
  });

  it("reopens once several short all-ins add up to a full raise", () => {
    const g = new Game({ A: 500, B: 150, C: 200, D: 500 }).deal().play("D 100", "A call", "B 150", "C 200");
    expect(g.options).toMatchObject({ player: "D", call: 100, raise: { min: 280 } });
  });

  it("reopens after a full all-in raise", () => {
    const g = new Game({ A: 500, B: 180, C: 500, D: 500 }).deal().play("D 100", "A call", "B 180", "C fold");
    expect(g.options).toMatchObject({ player: "D", raise: { min: 260 } });
  });

  it("returns an uncalled bet", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().play("A 300", "B fold", "C fold");
    expect(g.events).toContainEqual({ type: "returned", player: "A", amount: 280 });
    expect([g.state.phase, g.stack("A")]).toEqual(["between", 530]);
  });

  it("returns only what the shorter stack could not match", () => {
    const g = new Game({ A: 500, B: 120 }).deal().play("A 500", "B call");
    expect([g.stack("A"), pots(g)]).toEqual([380, [[240, "AB"]]]);
  });

  it("returns the part of an ante nobody could match", () => {
    const g = new Game({ A: 500, B: 3 }, { ...BLINDS, ante: 5 }).deal();
    expect([g.stack("A"), g.bet("A"), pots(g)]).toEqual([497, 0, [[6, "AB"]]]);
  });

  it("asks nothing of the last player with chips when nobody can call more", () => {
    const g = new Game({ A: 500, B: 5 }).deal(); // B is all-in on the big blind, A already covers it
    expect([g.state.phase, g.state.hand!.cardsToCome, pots(g)]).toEqual(["showdown", 5, [[10, "AB"]]]);
  });

  it("goes straight to showdown when everyone is all-in before the flop", () => {
    const g = new Game({ A: 500, B: 200, C: 80 }).deal().play("A 500", "B call", "C call");
    expect([g.state.phase, g.state.hand!.cardsToCome, g.stack("A")]).toEqual(["showdown", 5, 300]);
    expect(pots(g)).toEqual([[240, "ABC"], [240, "AB"]]);
    g.award(0, "C").award(1, "A");
    expect([g.stack("A"), g.stack("B"), g.stack("C")]).toEqual([540, 0, 240]);
    expect(readyPlayers(g.state)).toEqual(["A", "C"]);
  });
});

describe("pots and showdown", () => {
  it("awards each side pot separately and only to players eligible for it", () => {
    const g = new Game({ A: 500, B: 200, C: 80 }).deal().play("A 500", "B call", "C call");
    g.refuses({ type: "award", pot: 1, winners: ["A"] }, "wrong_pot").award(0, "C");
    g.refuses({ type: "award", pot: 1, winners: ["C"] }, "not_eligible");
    g.refuses({ type: "award", pot: 1, winners: ["A", "A"] }, "not_eligible");
    g.refuses({ type: "award", pot: 1, winners: [] }, "not_eligible");
    g.refuses({ type: "deal" }, "not_now").award(1, "A", "B");
    expect([g.stack("A"), g.stack("B")]).toEqual([420, 120]);
  });

  it("gives odd chips to the winners nearest the left of the button", () => {
    const g = new Game({ A: 500, B: 500, C: 500, D: 500 }, { smallBlind: 5, bigBlind: 25, ante: 0 }).deal();
    g.play("D call", "A call", "B fold", "C check", "C check", "D check", "A check", "C check", "D check", "A check", "C check", "D check", "A check");
    expect(pots(g)).toEqual([[80, "ACD"]]);
    g.award(0, "A", "C", "D"); // 80 = 27 + 27 + 26, and A is the button, so last
    expect([g.stack("C"), g.stack("D"), g.stack("A")]).toEqual([502, 502, 501]);
  });

  it("gives a side pot with one possible winner to them without asking", () => {
    const g = new Game({ A: 500, B: 500, C: 50 }).deal().play("A 100", "B call", "C call", "B check", "A 60", "B fold");
    expect(g.events).toContainEqual({ type: "won", player: "A", amount: 100, pot: 1, chop: false });
    expect(g.state.hand!.pots.map((p) => [p.amount, p.shares === null])).toEqual([[150, true], [100, false]]);
  });

  it("says who shows first", () => {
    const start = () => new Game({ A: 500, B: 500, C: 500 }).deal().play("A call", "B call", "C check", "B check", "C check", "A check", "B check", "C check", "A check");
    expect(showsFirst(start().play("B check", "C check", "A check").state)).toBe("B");
    expect(showsFirst(start().play("B check", "C 40", "A call", "B fold").state)).toBe("C");
  });
});

describe("rebuys and seats", () => {
  const rebuy = (player: string, amount: number): Command => ({ type: "rebuy", player, amount });

  it("adds a folded player's rebuy at once and keeps a live player's until the hand ends", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().play("A fold").do(rebuy("A", 200));
    expect(g.stack("A")).toBe(700);
    g.do(rebuy("B", 300));
    expect([g.stack("B"), g.state.seats[1]!.waitingRebuy]).toEqual([490, 300]);
    g.refuses(rebuy("B", 1), "not_now").play("B fold");
    expect([g.stack("B"), g.state.seats[1]!.boughtIn]).toEqual([790, 800]);
  });

  it("does not let a waiting rebuy save an all-in player from losing", () => {
    const g = new Game({ A: 500, B: 500 }).deal().play("A 500").do(rebuy("A", 500)).play("B call").award(0, "B");
    expect([g.stack("A"), g.stack("B")]).toEqual([500, 1000]);
  });

  it("allows 1 up to the buy-in, any number of times, without reaching zero", () => {
    const g = new Game({ A: 500, B: 500 }).do(rebuy("A", 1)).do(rebuy("A", 500)).do(rebuy("A", 500));
    expect(g.stack("A")).toBe(1501);
    for (const amount of [0, -5, 501, 1.5, NaN, Infinity]) g.refuses(rebuy("A", amount), "bad_amount");
  });

  it("deals a newcomer in from the next hand, after a big blind", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().do({ type: "join", player: "N", after: "A" });
    expect(g.state.seats.map((s) => s.id)).toEqual(["A", "N", "B", "C"]);
    g.play("A fold", "B fold").deal(); // N is next to deal, B and C post the blinds
    expect([g.state.button, g.bet("N"), g.bet("B"), g.bet("C"), g.toAct]).toEqual(["N", 20, 10, 20, "A"]);
    g.play("A call");
    expect(g.options).toMatchObject({ player: "N", canCheck: true });
    g.play("N check", "B call", "C check").refuses({ type: "join", player: "N", after: "A" }, "already_seated");
  });

  it("sitting out during a hand starts with the next one", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().do({ type: "sitOut", player: "A" });
    expect(g.toAct).toBe("A");
    g.play("A fold", "B fold").deal();
    expect(g.state.seats[0]!.dealtIn).toBe(false);
    g.play("B fold").refuses({ type: "sitOut", player: "A" }, "not_now").do({ type: "sitIn", player: "A" }).deal();
    expect(g.bet("A")).toBe(20);
  });

  it("ends only between hands, and nothing happens after that", () => {
    const g = new Game({ A: 500, B: 500 }).deal().refuses({ type: "end" }, "not_now").play("A fold").do({ type: "end" });
    g.refuses({ type: "deal" }, "not_now").refuses(rebuy("A", 5), "not_now");
  });

  it("refuses impossible tables", () => {
    const make = (players: string[], extra = {}) => () => createGame({ players, firstDealer: players[0]!, buyIn: 500, blinds: BLINDS, ...extra });
    expect(make([])).toThrow("need_two_players");
    new Game({ A: 500 }).refuses({ type: "deal" }, "need_two_players");
    expect(make([..."ABCDEFGHIJ"])).toThrow("table_full");
    expect(make(["A", "A"])).toThrow("already_seated");
    expect(make(["A", "B"], { buyIn: 10 })).toThrow("bad_amount");
    expect(make(["A", "B"], { buyIn: 500.5 })).toThrow("bad_amount");
  });
});

describe("away and leaving", () => {
  const away = (player: string): Command => ({ type: "away", player });

  it("checks for an away player when that is free, and folds otherwise", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().play("A call", "B call");
    g.do(away("C")); // the big blind may check
    expect([g.state.hand!.street, g.toAct]).toEqual(["flop", "B"]);
    g.play("B check"); // C checks by itself
    expect(g.toAct).toBe("A");
    g.play("A 50", "B call");
    expect([g.state.hand!.street, g.state.seats[2]!.folded, g.toAct]).toEqual(["turn", true, "B"]);
  });

  it("sits an away player out from the next hand until they return", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().do(away("A")).play("B fold").deal();
    expect(g.state.seats[0]!.dealtIn).toBe(false);
    g.play("B fold").do({ type: "back", player: "A" }).deal();
    expect([g.state.seats[0]!.dealtIn, g.bet("A")]).toEqual([true, 20]);
  });

  it("does not take an all-in player's chance to win", () => {
    const g = new Game({ A: 500, B: 100, C: 500 }).deal().play("A call", "B 100").do(away("B")).play("C call", "A call");
    g.play("C check", "A check", "C check", "A check", "C check", "A check").award(0, "B");
    expect(g.stack("B")).toBe(300);
    expect(contenders(new Game({ A: 500, B: 100 }).deal().play("A 500", "B call").do(away("B")).state)).toEqual(["A"]);
  });

  it("keeps the chips of someone who left, and never deals them in again", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().do({ type: "leave", player: "A" }).play("B fold");
    g.refuses({ type: "sitIn", player: "A" }, "not_now").refuses({ type: "back", player: "A" }, "not_now").refuses({ type: "rebuy", player: "A", amount: 5 }, "not_now");
    expect([g.stack("A"), readyPlayers(g.state)]).toEqual([500, ["B", "C"]]);
  });

  it("finishes the hand when everyone is away", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).deal().do(away("B")).do(away("C")).do(away("A"));
    expect(["between", "showdown"]).toContain(g.state.phase);
  });

  it("arranges seats before the first hand only", () => {
    const g = new Game({ A: 500, B: 500, C: 500 }).do({ type: "order", players: ["C", "A", "B"], firstDealer: "B" });
    expect([g.state.seats.map((s) => s.id).join(""), g.state.button]).toEqual(["CAB", "B"]);
    g.refuses({ type: "order", players: ["C", "A"], firstDealer: "C" }, "unknown_player");
    g.do({ type: "unseat", player: "B" });
    expect([g.state.seats.length, g.state.button]).toEqual([2, "C"]);
    g.deal().refuses({ type: "unseat", player: "A" }, "not_now").refuses({ type: "order", players: ["A", "C"], firstDealer: "A" }, "not_now");
  });
});

describe("undo", () => {
  const start = (): Recorded => ({ state: new Game({ A: 500, B: 500, C: 500 }).state, past: [] });
  const all = (r: Recorded, ...commands: Command[]) => commands.reduce((x, c) => record(x, c).next, r);
  const hand: Command[] = [{ type: "deal" }, { type: "fold", player: "A" }, { type: "fold", player: "B" }];
  const second: Command[] = [{ type: "deal" }, { type: "fold", player: "B" }, { type: "fold", player: "C" }];

  it("restores each earlier state exactly, and says what was taken back", () => {
    let r = start();
    const seen = [r.state];
    for (const c of hand) seen.push((r = record(r, c).next).state);
    for (const event of ["fold", "fold", "dealt"]) {
      seen.pop();
      const back = undo(r);
      expect(back.undone.type).toBe(event);
      expect((r = back.next).state).toEqual(seen.at(-1));
    }
    expect(() => undo(r)).toThrow("not_now");
  });

  it("reaches the hand just finished but not the one before", () => {
    expect(all(start(), ...hand, ...second.slice(0, 2)).past).toHaveLength(5);
    expect(all(start(), ...hand, ...second).past).toHaveLength(3); // only the second hand now
    const third = all(start(), ...hand, ...second, { type: "deal" });
    expect(third.past.map((s) => s.event.type)).toEqual(["dealt", "fold", "fold", "dealt"]);
  });

  it(`keeps at most ${MAX_UNDO} steps`, () => {
    const many = Array.from({ length: 15 }, (): Command => ({ type: "rebuy", player: "A", amount: 1 }));
    const r = all(start(), ...many);
    expect(r.past).toHaveLength(MAX_UNDO);
    expect(r.past[0]!.before.seats[0]!.stack).toBe(505);
  });

  it("never brings back someone who left", () => {
    let r = all(start(), ...hand.slice(0, 2), { type: "leave", player: "C" });
    while (r.past.length) {
      r = undo(r).next;
      expect([r.state.seats[2]!.left, chips(r.state)]).toEqual([true, 1500]);
    }
  });

  it("never removes someone who joined", () => {
    let r = all(start(), ...hand.slice(0, 2), { type: "join", player: "N", after: "C" });
    while (r.past.length) {
      r = undo(r).next;
      expect(r.state.seats.map((s) => s.id)).toContain("N");
      expect(chips(r.state)).toBe(2000);
    }
  });
});

describe("random games", () => {
  /** A repeatable random source, so a failure can be replayed from its seed. */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };

  /** The slow, obvious way: look at each chip level on its own. */
  function slowPots(state: GameState): Map<string, number> {
    const result = new Map<string, number>();
    const most = Math.max(...state.seats.map((s) => s.inPot));
    for (let level = 1; level <= most; level++) {
      const inThisLayer = state.seats.filter((s) => s.inPot >= level);
      const canWin = inThisLayer.filter((s) => !s.folded).map((s) => s.id).join();
      if (!canWin) throw new Error("chips nobody can win");
      result.set(canWin, (result.get(canWin) ?? 0) + inThisLayer.length);
    }
    return result;
  }
  const asMap = (list: Pot[]) => new Map(list.map((p) => [p.eligible.join(), p.amount]));

  // Four separate runs, so a failure is quick to find.
  it.each([1, 2, 3, 4])("10,000 hands in total: chips always balance and side pots match the slow count (run %i)", (run) => {
    const rnd = random(run);
    const int = (from: number, to: number) => from + Math.floor(rnd() * (to - from + 1));
    const pick = <T>(list: T[]) => list[int(0, list.length - 1)]!;
    const seen = { sidePots: 0, chops: 0, rebuys: 0, waiting: 0, shortRaises: 0, showdowns: 0, away: 0 };
    let hands = 0;
    let problem = "";
    const balanced = (s: GameState) => {
      // Plain checks: calling expect() a million times would be slow.
      if (chips(s) !== bought(s)) problem = `chips ${chips(s)} but bought ${bought(s)}`;
      if (s.seats.some((x) => !Number.isSafeInteger(x.stack) || x.stack < 0 || x.bet < 0 || x.inPot < 0)) problem = "impossible amount";
    };

    while (hands < 2500) {
      const players = Array.from({ length: int(2, 9) }, (_, i) => `p${i}`);
      const bigBlind = int(2, 40);
      const blinds = { smallBlind: int(1, bigBlind), bigBlind, ante: rnd() < 0.3 ? int(1, bigBlind) : 0 };
      let state = createGame({ players, firstDealer: pick(players), buyIn: int(bigBlind, 600), blinds });
      for (const seat of state.seats) seat.stack = seat.boughtIn = int(1, 900);
      const go = (command: Command) => {
        const { state: next, events } = apply(state, command);
        state = next;
        balanced(state);
        for (const e of events) {
          if (e.type === "rebuy") seen.rebuys++;
          if (e.type === "rebuyWaiting") seen.waiting++;
        }
      };

      for (let n = 0; n < 12 && hands < 2500; n++) {
        for (const seat of state.seats) {
          if (seat.left) continue;
          if (seat.stack === 0 ? rnd() < 0.8 : rnd() < 0.1) go({ type: "rebuy", player: seat.id, amount: int(1, state.buyIn) });
          if (rnd() < 0.05 && !seat.left) go({ type: seat.sittingOut ? "sitIn" : "sitOut", player: seat.id });
        }
        if (state.seats.length < 9 && rnd() < 0.05) go({ type: "join", player: `j${hands}`, after: pick(state.seats).id });
        if (readyPlayers(state).length < 2) break;
        go({ type: "deal" });
        hands++;
        let last = state;
        for (let turns = 0; state.phase === "betting"; turns++) {
          if (turns > 400) throw new Error("the hand never ends");
          last = state;
          const o = options(state)!;
          const seat = state.seats.find((s) => s.id === o.player)!;
          if (!seat.dealtIn || seat.folded || seat.stack === 0) throw new Error("asked someone who cannot act");
          if (rnd() < 0.03) {
            const who = pick(state.seats);
            if (who.waitingRebuy === 0 && !who.left) go({ type: "rebuy", player: who.id, amount: int(1, state.buyIn) });
          }
          if (rnd() < 0.01) {
            const who = pick(state.seats);
            if (!who.left) go(who.away ? { type: rnd() < 0.7 ? "back" : "leave", player: who.id } : { type: "away", player: who.id });
            seen.away++;
            continue; // the turn may have moved
          }
          const r = rnd();
          if (o.raise && r < 0.35) {
            const to = r < 0.08 ? o.raise.max : r < 0.2 ? o.raise.min : int(o.raise.min, o.raise.max);
            if (to - state.hand!.currentBet < state.hand!.minRaise) seen.shortRaises++;
            go({ type: "raise", player: o.player, to });
          } else if (o.canCheck) go({ type: "check", player: o.player });
          else go({ type: r > 0.8 ? "fold" : "call", player: o.player });
        }
        if (state.phase === "showdown") {
          seen.showdowns++;
          if (state.hand!.pots.length > 1) seen.sidePots++;
          expect(asMap(state.hand!.pots)).toEqual(slowPots(state));
          expect(buildPots(state.seats).map((p) => p.amount)).toEqual(state.hand!.pots.map((p) => p.amount));
          // Random hand strengths with plenty of ties. The best eligible hands win each pot.
          const strength = new Map(state.seats.map((s) => [s.id, int(1, 4)]));
          const fair = new Map<string, number>(); // each winner's exact share, before odd chips
          const before = new Map(state.seats.map((s) => [s.id, s.stack + s.waitingRebuy]));
          let shared = 0;
          for (;;) {
            const i = state.hand!.pots.findIndex((p) => !p.shares);
            if (state.phase !== "showdown") break;
            const { eligible, amount } = state.hand!.pots[i]!;
            const best = Math.max(...eligible.map((id) => strength.get(id)!));
            const winners = eligible.filter((id) => strength.get(id) === best);
            if (winners.length > 1) seen.chops++;
            for (const id of winners) fair.set(id, (fair.get(id) ?? 0) + amount / winners.length);
            shared++;
            go({ type: "award", pot: i, winners });
          }
          for (const s of state.seats) {
            const won = s.stack - before.get(s.id)!;
            if (Math.abs(won - (fair.get(s.id) ?? 0)) >= shared) problem = `${s.id} won ${won}, fair share ${fair.get(s.id)}`;
          }
        }
        if (last.handNumber !== state.handNumber) problem = "hand number changed";
        if (problem) throw new Error(`${problem} (run ${run}, hand ${hands})`);
      }
    }
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(50);
  });
});
