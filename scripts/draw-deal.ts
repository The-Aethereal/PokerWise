/**
 * Draws docs/deal-dark.svg and docs/deal-light.svg: one hand, dealt by the table's own code and proved
 * by the browser's own check. Run it with `npm run draw`. It deals until the showdown is worth watching.
 */
import { writeFileSync } from "node:fs";
import { chooseNumber, checkHand, commitTo } from "../src/cards/check";
import { describeHand, evaluate, type HandKind } from "../src/cards/evaluator";
import { FULL_DECK } from "../src/cards/cards";
import { dealCards, sealDecks, sha256, shuffle } from "../src/server/dealer";

const PLAYERS = ["ada", "bix", "mia"];
const WORDS: Record<HandKind, string> = { high: "high card", pair: "a pair", twoPair: "two pair", trips: "three of a kind", straight: "a straight", flush: "a flush", fullHouse: "a full house", quads: "four of a kind", straightFlush: "a straight flush" };

async function deal() {
  const sealed = sealDecks(crypto.randomUUID());
  const values = Object.fromEntries(PLAYERS.map((id) => [id, chooseNumber()]));
  const commits = Object.fromEntries(await Promise.all(PLAYERS.map(async (id) => [id, await commitTo(values[id]!)] as const)));
  const { fair, dealt } = dealCards(sealed, PLAYERS, commits, values);
  const p = sha256([fair.roots.A, fair.roots.B, fair.handId, ...PLAYERS.map((id) => values[id]!)].join("|"));
  const positions = shuffle(FULL_DECK.map((_, i) => i), p, "positions");
  const board = dealt.board.slice(0, 5);
  const hands = PLAYERS.map((id) => {
    const cards = [...dealt.holes[id]!, ...board].map((c) => c.card);
    return { id, holes: dealt.holes[id]!, cards, score: evaluate(cards), kind: describeHand(cards).kind };
  });
  const [first, second] = [...hands].sort((a, b) => b.score - a.score);
  return { fair, values, positions, board, hands, winner: first!, second: second!, usedB: parseInt(p[0]!, 16) >= 8 };
}

type Deal = Awaited<ReturnType<typeof deal>>;
let hand: Deal;
do hand = await deal();
while (!(hand.usedB && hand.winner.kind === "fullHouse" && ["flush", "straight"].includes(hand.second.kind)));

const checked = await checkHand(hand.fair, null, { mine: null, board: hand.board, shown: Object.fromEntries(hand.hands.map((h) => [h.id, h.holes])) });
if (!checked.ok) throw new Error(`this hand fails the check: ${checked.problem}`);

/** The five cards that win. */
const five = (() => {
  const { cards, score } = hand.winner;
  for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) {
    const rest = cards.filter((_, i) => i !== a && i !== b);
    if (evaluate(rest) === score) return new Set(rest);
  }
  throw new Error("no winning five");
})();

const SECONDS = 19;
const SUITS: Record<string, string> = {
  s: "M12 2C9 7 3 10 3 15a4.500 4.500 0 0 0 7.500 3.300L9 22h6l-1.500-3.700A4.500 4.500 0 0 0 21 15c0-5-6-8-9-13z",
  h: "M12 21C6 16 2 12.500 2 8a5 5 0 0 1 10-2 5 5 0 0 1 10 2c0 4.500-4 8-10 13z",
  d: "M12 2l8 10-8 10-8-10z",
  c: "M12 2a4.600 4.600 0 0 0-4 6.900A4.600 4.600 0 1 0 10.800 16L9 22h6l-1.800-6A4.600 4.600 0 1 0 16 8.900 4.600 4.600 0 0 0 12 2z",
};
const THEMES = {
  dark: { text: "#e6edf3", muted: "#9198a1", tile: "#21262d", gold: "#f0a84b", blue: "#79c0ff", red: "#f85149", dark: "#9198a1", card: "#e6edf3", edge: "#e6edf3", cardRed: "#cf222e", cardDark: "#1f2328" },
  light: { text: "#1f2328", muted: "#59636e", tile: "#e6eaef", gold: "#b45309", blue: "#0969da", red: "#cf222e", dark: "#59636e", card: "#ffffff", edge: "#8c959f", cardRed: "#cf222e", cardDark: "#1f2328" },
} as const;

function draw(theme: keyof typeof THEMES): string {
  const c = THEMES[theme];
  const frames: string[] = [];
  /** Shows something from one second to another. What is still there at the end is also the still picture. */
  const during = (from: number, to: number | null, inside: string) => {
    const at = (s: number) => `${((s / SECONDS) * 100).toFixed(2)}%`;
    const name = `k${frames.length}`;
    const start = from > 0 ? `0%,${at(from)}{opacity:0}${at(from + 0.25)}` : "0%";
    frames.push(`@keyframes ${name}{${start},${to === null ? "100%" : at(to)}{opacity:1}${to === null ? "" : `${at(to + 0.05)},100%{opacity:0}`}}`);
    return `<g class="v" style="animation-name:${name}${to === null ? "" : ";--o:0"}">${inside}</g>`;
  };
  const text = (x: number, y: number, size: number, fill: string, words: string, more = "") => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${more}>${words}</text>`;
  const bold = ' font-weight="700"';
  const mono = ' font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"';
  const tileX = (i: number) => 200 + i * 17;
  const tile = (i: number, y: number, fill: string) => `<rect x="${tileX(i)}" y="${y}" width="13" height="42" rx="3" fill="${fill}"/>`;
  const card = (x: number, y: number, name: string) => {
    const fill = "hd".includes(name[1]!) ? c.cardRed : c.cardDark;
    return `<rect x="${x + 1}" y="${y + 1}" width="50" height="70" rx="7" fill="${c.card}" stroke="${c.edge}" stroke-width="2"/>${text(x + 26, y + 32, 27, fill, name[0] === "T" ? "10" : name[0]!, `${bold} text-anchor="middle"`)}<path transform="translate(${x + 15} ${y + 41}) scale(.92)" fill="${fill}" d="${SUITS[name[1]!]}"/>`;
  };
  const out: string[] = [];

  for (const [name, y] of [["A", 14], ["B", 78]] as const) {
    out.push(text(8, y + 20, 26, c.text, `deck ${name}`, bold), text(8, y + 43, 19, c.muted, hand.fair.roots[name].slice(0, 12), mono));
    for (let i = 0; i < 52; i++) out.push(tile(i, y, c.tile));
  }
  // The unused deck opens as a wave. Red and grey tell the suits apart.
  hand.fair.unused.cards.forEach((name, i) => out.push(during(7.6 + i * 0.025, null, tile(i, 14, "hd".includes(name[1]!) ? c.red : c.dark))));

  const TOP = 156;
  const groups = [8, 276, 544];
  const holesAt = (n: number, round: number) => 9.8 + (round * 3 + n) * 0.22;
  hand.hands.forEach(({ id, holes }, n) => {
    const x = groups[n]!;
    const wins = id === hand.winner.id;
    out.push(text(x, TOP + 46, 28, c.text, id, bold));
    out.push(during(2.6 + n * 0.6, 9.5, text(x + 66, TOP + 45, 22, c.gold, `+${hand.values[id]!.slice(0, 8)}`, mono)));
    holes.forEach((seen, round) => {
      const at = holesAt(n, round);
      const spot = x + 66 + round * 56;
      out.push(during(at, null, tile(hand.positions[seen.dealt]!, 78, c.gold)));
      if (five.has(seen.card)) out.push(during(at, null, card(spot, TOP, seen.card)));
      else out.push(during(at, 14.4, card(spot, TOP, seen.card)), during(14.4, null, `<g opacity=".38">${card(spot, TOP, seen.card)}</g>`));
    });
    out.push(during(14.4, null, text(x + 66, TOP + 100, 21, wins ? c.gold : c.muted, WORDS[hand.hands[n]!.kind], wins ? bold : "")));
  });
  hand.board.forEach((seen, i) => {
    const at = i < 3 ? 11.8 + i * 0.15 : i === 3 ? 12.7 : 13.5;
    const spot = 812 + i * 56;
    out.push(during(at, null, tile(hand.positions[seen.dealt]!, 78, c.blue)));
    if (five.has(seen.card)) out.push(during(at, null, card(spot, TOP, seen.card)));
    else out.push(during(at, 14.4, card(spot, TOP, seen.card)), during(14.4, null, `<g opacity=".38">${card(spot, TOP, seen.card)}</g>`));
  });

  const say = (from: number, to: number | null, words: string) => out.push(during(from, to, text(8, 314, 26, to === null ? c.gold : c.muted, words, ' font-weight="600"')));
  say(0, 2.4, "Two shuffled decks are sealed, each by its fingerprint.");
  say(2.5, 5.2, "Then every phone adds a secret number.");
  say(5.3, 7.4, "Together, the numbers pick deck B and the places to deal from.");
  say(7.5, 9.6, "Deck A is opened, to show it held 52 different cards.");
  say(9.7, 14.3, "The hand is dealt from deck B.");
  say(14.4, null, `Each phone proves every card it sees. ${hand.winner.id} wins with ${WORDS[hand.winner.kind]}.`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 330" role="img" aria-labelledby="t d"><title id="t">A PokerWise hand, dealt fairly</title><desc id="d">Two shuffled decks are sealed, three phones each add a secret number, and together the numbers pick deck B. Deck A is opened to show 52 different cards. The hand is dealt from deck B, and ${hand.winner.id} wins with ${WORDS[hand.winner.kind]} against ${WORDS[hand.second.kind]}.</desc>
<style>.v{opacity:var(--o,1)}@media (prefers-reduced-motion:no-preference){.v{animation-duration:${SECONDS}s;animation-iteration-count:infinite;animation-timing-function:linear}${frames.join("")}}</style>
<g font-family='-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif'>${out.join("")}</g></svg>
`;
}

for (const theme of ["dark", "light"] as const) writeFileSync(`docs/deal-${theme}.svg`, draw(theme));
console.log(`${hand.winner.id} wins with ${WORDS[hand.winner.kind]}, ${checked.cards} cards proved`);
