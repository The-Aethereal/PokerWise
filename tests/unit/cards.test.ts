import { describe, expect, it } from "vitest";
import { FULL_DECK } from "../../src/cards/cards";
import { boardStart, checkHand, chooseNumber, commitTo, dealtTo } from "../../src/cards/check";
import { describeHand, evaluate, evaluateRanks } from "../../src/cards/evaluator";
import type { FairRecord, SeenCard } from "../../src/cards/fair";
import { winChances } from "../../src/cards/odds";
import { dealCards, sealDecks, sha256, shuffle, treeOf } from "../../src/server/dealer";

const hand = (text: string) => text.split(" ");

describe("hand evaluator", () => {
  it("counts every kind among all 2,598,960 five-card hands", () => {
    const counts = new Array<number>(10).fill(0);
    const ranks = FULL_DECK.map((_, i) => (i % 13) + 2);
    const suits = FULL_DECK.map((_, i) => Math.floor(i / 13));
    const r = [0, 0, 0, 0, 0];
    const s = [0, 0, 0, 0, 0];
    const set = (at: number, c: number) => ((r[at] = ranks[c]!), (s[at] = suits[c]!));
    for (let a = 0; a < 48; a++) {
      set(0, a);
      for (let b = a + 1; b < 49; b++) {
        set(1, b);
        for (let c = b + 1; c < 50; c++) {
          set(2, c);
          for (let d = c + 1; d < 51; d++) {
            set(3, d);
            for (let e = d + 1; e < 52; e++) {
              set(4, e);
              const score = evaluateRanks(r, s);
              const kind = Math.floor(score / 1048576);
              counts[kind === 8 && Math.floor(score / 65536) % 16 === 14 ? 9 : kind]!++;
            }
          }
        }
      }
    }
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 36, 4]);
  }, 60_000);

  it("ranks hands in the right order", () => {
    const order = ["Ah Kd 9s 7c 3h", "2h 2d 3s 4c 5h", "Ah Ad Ks Qc Jh", "2h 2d 3s 3c 4h", "2h 2d 2s 3c 4h", "Ah 2d 3s 4c 5h", "2h 3d 4s 5c 6h", "Ts Jd Qs Kc Ah", "2h 4h 5h 6h 7h", "2h 2d 2s 3c 3h", "2h 2d 2s 2c 3h", "Ah 2h 3h 4h 5h", "9h Th Jh Qh Kh", "Th Jh Qh Kh Ah"];
    const scores = order.map((h) => evaluate(hand(h)));
    expect([...scores].sort((a, b) => a - b)).toEqual(scores);
    expect(new Set(scores).size).toBe(scores.length);
  });

  it("compares kickers, and ties when only suits differ", () => {
    const beats = (a: string, b: string) => evaluate(hand(a)) - evaluate(hand(b));
    expect(beats("Ah Ad Ks 9c 3h", "As Ac Qs Jc Th")).toBeGreaterThan(0);
    expect(beats("Ah Ad Ks 9c 4h", "As Ac Kd 9h 3h")).toBeGreaterThan(0);
    expect(beats("Kh Kd 4s 4c Ah", "Ks Kc 4h 4d Qh")).toBeGreaterThan(0);
    expect(beats("Ah Kd 9s 7c 3h", "As Kc 9d 7h 3c")).toBe(0);
    expect(beats("Ah Kh 9h 7h 3h", "Ad Kd 9d 7d 2d")).toBeGreaterThan(0);
  });

  it("plays the board, uses three pairs properly, and finds the wheel in seven cards", () => {
    const board = "Ts Js Qs Ks As";
    expect(evaluate(hand(`${board} 2h 3d`))).toBe(evaluate(hand(`${board} 9s 8s`)));
    expect(describeHand(hand("Ah Ad Kh Kd Qh Qd 2s"))).toEqual({ kind: "twoPair", ranks: [14, 13] });
    expect(evaluate(hand("Ah Ad Kh Kd Qh Qd 2s"))).toBe(evaluate(hand("Ah Ad Kh Kd Qh")));
    expect(evaluate(hand("Ah 2d 3s 4c 5h Kd Ks"))).toBe(evaluate(hand("Ah 2d 3s 4c 5h")));
    expect(describeHand(hand("9h 9d 9s 4c 4h 4d Ks"))).toEqual({ kind: "fullHouse", ranks: [9, 4] });
  });

  it("agrees with the best of all 21 five-card choices on 20,000 random seven-card hands", () => {
    for (let n = 0; n < 20_000; n++) {
      const cards = shuffle(FULL_DECK, sha256(`seven ${Math.floor(n / 7)}`), "x").slice((n % 7) * 7, (n % 7) * 7 + 7);
      let best = 0;
      for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) best = Math.max(best, evaluate(cards.filter((_, i) => i !== a && i !== b)));
      if (evaluate(cards) !== best) throw new Error(cards.join(" "));
    }
  }, 30_000);
});

describe("win chances", () => {
  it("matches known match-ups and adds up to one", () => {
    const [aces, kings] = winChances([hand("As Ah"), hand("Ks Kh")], []);
    expect(aces).toBeGreaterThan(0.78);
    expect(aces).toBeLessThan(0.86);
    expect(aces! + kings!).toBeCloseTo(1, 6);
    // Nine clubs among 44 unseen cards complete the flush.
    expect(winChances([hand("As Ad"), hand("Kc Qc")], hand("2c 7c Jh 4d"))[1]).toBeCloseTo(9 / 44, 6);
    expect(winChances([hand("2h 3d"), hand("4c 5d")], hand("Ts Js Qs Ks As"))).toEqual([0.5, 0.5]);
  });
});

describe("fair dealing", () => {
  const players = ["p1", "p2", "p3"];
  async function deal(order = players, taking = order) {
    const sealed = sealDecks(crypto.randomUUID());
    const values = Object.fromEntries(taking.map((id) => [id, chooseNumber()]));
    const commits = Object.fromEntries(await Promise.all(taking.map(async (id) => [id, await commitTo(values[id]!)] as const)));
    return { sealed, ...dealCards(sealed, order, commits, values) };
  }
  const everything = ({ dealt }: { dealt: { holes: Record<string, SeenCard[]>; board: SeenCard[] } }) => [...Object.values(dealt.holes).flat(), ...dealt.board];

  it("the browser's check accepts honest hands from the dealer", async () => {
    for (let n = 0; n < 25; n++) {
      const order = Array.from({ length: 2 + (n % 8) }, (_, i) => `p${i}`);
      const d = await deal(order, order.slice(0, 1 + (n % order.length)));
      expect(await checkHand(d.fair, { player: "p0", value: d.fair.values.p0!, roots: d.sealed.roots }, everything(d))).toEqual({ ok: true, cards: order.length * 2 + 10 });
    }
  });

  it("deals one card each, a second card each, then the board", async () => {
    const { fair, dealt } = await deal();
    expect(players.map((id) => dealt.holes[id]!.map((c) => c.dealt))).toEqual([[0, 3], [1, 4], [2, 5]]);
    expect(players.map((id) => dealtTo(fair, id))).toEqual([[0, 3], [1, 4], [2, 5]]);
    expect(dealt.board[0]!.dealt).toBe(boardStart(fair));
  });

  it("rejects a swapped card, a changed salt, a wrong place and a repeated card", async () => {
    const d = await deal();
    const [first, second] = d.dealt.holes.p1 as [SeenCard, SeenCard];
    const other = FULL_DECK.find((c) => c !== first.card)!;
    for (const bad of [[{ ...first, card: other }], [{ ...first, salt: "00".repeat(16) }], [{ ...first, dealt: second.dealt }], [{ ...first, dealt: 99 }], [first, first], [{ ...first, proof: first.proof.slice(1) }], [{ ...first, proof: [...first.proof, first.salt] }]]) {
      expect(await checkHand(d.fair, null, bad)).toMatchObject({ ok: false, problem: "bad_card" });
    }
  });

  it("rejects a late or changed commitment, and leaving someone's number out", async () => {
    const { fair } = await deal();
    const late: FairRecord = { ...fair, values: { ...fair.values, p1: chooseNumber() } };
    expect(await checkHand(late, null, [])).toEqual({ ok: false, problem: "bad_commit" });
    const { p1: _, ...rest } = fair.values;
    expect(await checkHand({ ...fair, values: rest }, null, [])).toEqual({ ok: false, problem: "bad_commit" });
    expect(await checkHand(fair, { player: "p1", value: chooseNumber(), roots: fair.roots }, [])).toEqual({ ok: false, problem: "missing_me" });
    expect(await checkHand(fair, { player: "p1", value: fair.values.p1!, roots: { ...fair.roots, B: fair.roots.A } }, [])).toEqual({ ok: false, problem: "changed_decks" });
    expect(await checkHand({ ...fair, commits: {}, values: {} }, null, [])).toEqual({ ok: false, problem: "no_values" });
  });

  it("catches a deck with a duplicate whenever that deck is the one opened, which is about half the time", async () => {
    let caught = 0;
    for (let n = 0; n < 80; n++) {
      const sealed = sealDecks(`hand ${n}`);
      sealed.decks.A.cards[0] = sealed.decks.A.cards[1]!; // the cheat fakes deck A and seals it properly
      sealed.roots.A = treeOf(sealed.handId, "A", sealed.decks.A).at(-1)![0]!;
      const value = chooseNumber();
      const { fair } = dealCards(sealed, ["p1", "p2"], { p1: await commitTo(value) }, { p1: value });
      const result = await checkHand(fair, null, []);
      if (!result.ok) {
        expect(result.problem).toBe("bad_deck");
        caught++;
      }
    }
    expect(caught).toBeGreaterThan(20);
    expect(caught).toBeLessThan(60);
  });

  it("rejects an opened deck that was swapped after sealing", async () => {
    const { fair } = await deal();
    const cards = [...fair.unused.cards];
    [cards[0], cards[1]] = [cards[1]!, cards[0]!];
    expect(await checkHand({ ...fair, unused: { ...fair.unused, cards } }, null, [])).toEqual({ ok: false, problem: "bad_deck" });
  });

  it("puts every card in every place about equally often", () => {
    const deals = 26_000;
    const seen = FULL_DECK.map(() => new Array<number>(52).fill(0));
    for (let n = 0; n < deals; n++) shuffle(FULL_DECK.map((_, i) => i), sha256(`deal ${n}`), "positions").forEach((card, place) => seen[card]![place]!++);
    const expected = deals / 52;
    const chi = seen.flat().reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
    // 51 x 51 degrees of freedom: mean 2601, standard deviation 72. Five of those either way.
    expect(Math.abs(chi - 2601)).toBeLessThan(361);
  }, 30_000);
});
