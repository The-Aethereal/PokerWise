import { describe, expect, it } from "vitest";
import { framesOf } from "../../src/client/learn/replay";
import { potTotal } from "../../src/engine/engine";
import type { HandRecord, LogEvent } from "../../src/shared/games";
import { awardsFor, styleOf, tallyHand, type Tallies, type Tally } from "../../src/stats/tally";

const hand = (events: LogEvent[], stacks = { a: 500, b: 500, c: 500 }): HandRecord => ({
  number: 1,
  at: 0,
  mode: "real-cards-own-phones",
  button: "a",
  seats: Object.entries(stacks).map(([id, stack]) => ({ id, stack, boughtIn: 500 })),
  dealt: Object.keys(stacks),
  events: [{ type: "dealt", hand: 1, player: "a" }, { type: "smallBlind", player: "b", amount: 10 }, { type: "bigBlind", player: "c", amount: 20 }, ...events],
  cards: null,
});
const bluff = hand([
  { type: "raise", player: "a", amount: 60, allIn: false },
  { type: "fold", player: "b" },
  { type: "call", player: "c", amount: 40, allIn: false },
  { type: "street", street: "flop" },
  { type: "check", player: "c" },
  { type: "bet", player: "a", amount: 100, allIn: false },
  { type: "fold", player: "c" },
  { type: "returned", player: "a", amount: 100 },
  { type: "won", player: "a", amount: 130, pot: 0, chop: false },
]);

describe("counting how people play", () => {
  it("counts joining, raising, betting and pots won by a bet", () => {
    const t = tallyHand({}, bluff);
    expect(t.a).toMatchObject({ hands: 1, joined: 1, raisedFirst: 1, bets: 2, calls: 0, steals: 1, biggestWin: 130 });
    expect(t.b).toMatchObject({ hands: 1, joined: 0, raisedFirst: 0, steals: 0 }); // a blind is not a choice
    expect(t.c).toMatchObject({ hands: 1, joined: 1, raisedFirst: 0, calls: 1 });
    expect(styleOf([t.a!, t.a!])).toEqual({ hands: 2, joined: 100, raisedFirst: 100, aggression: null });
    expect(styleOf([])).toEqual({ hands: 0, joined: null, raisedFirst: null, aggression: null });
  });

  it("gives awards only when someone stands out, over enough hands", () => {
    const base: Tally = { hands: 20, joined: 10, raisedFirst: 3, bets: 5, calls: 4, steals: 1, biggestWin: 300, lowest: -100 };
    const t: Tallies = { a: { ...base, steals: 5, biggestWin: 900 }, b: { ...base, calls: 15, lowest: -480 }, c: { ...base, joined: 2 } };
    expect(awardsFor(t, { a: 100, b: 200, c: -300 }, 500).map((x) => [x.kind, x.player])).toEqual([["biggestPot", "a"], ["comeback", "b"], ["bluffer", "a"], ["caller", "b"], ["rock", "c"]]);
    expect(awardsFor({ a: base, b: base }, { a: 0, b: 0 }, 500)).toEqual([]); // equal, so nobody
    expect(awardsFor({ a: { ...base, hands: 3, joined: 0 }, b: base }, {}, 5000).map((x) => x.kind)).toEqual([]);
  });
});

it("replays a hand move by move, with chips that add up in every picture", () => {
  const frames = framesOf(bluff, {});
  expect(frames.map((f) => f.events.at(-1)!.type)).toEqual(["bigBlind", "raise", "fold", "street", "check", "bet", "returned", "won"]);
  for (const { view } of frames) expect(view.state.seats.reduce((n, s) => n + s.stack, 0) + potTotal(view.state)).toBe(1500);
  expect(frames.at(-1)!.view.state.seats.map((s) => s.stack)).toEqual([570, 490, 440]);
});
