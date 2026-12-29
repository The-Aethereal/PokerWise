/**
 * The fairness check. It runs in every player's browser, on every hand, and uses nothing but the
 * browser's own SHA-256. Read it from top to bottom to see exactly what is proven.
 *
 *  1. Before the hand, the server shuffles two decks and publishes one hash (a Merkle root) of each.
 *  2. Each phone picks a secret number and sends only its hash. The full list of hashes goes to every
 *     phone, which remembers it. Only then do the phones reveal their numbers.
 *  3. P = SHA-256(rootA | rootB | hand id | the numbers in dealing order). Nobody can know P earlier.
 *  4. The first bit of P chooses the deck. P also shuffles the 52 positions. The first card dealt is
 *     the one at the first position, and so on: one card each, a second card each, then the board.
 *  5. The other deck is opened. It must hold 52 different cards, so a faked deck is caught half the time.
 *  6. Every card a player may see comes with a proof that it was sealed at its position, and that
 *     position must be the one the shuffle gives to that player, or to that place on the board.
 */
import type { FairRecord, SeenCard } from "./fair";

export type FairProblem = "changed_decks" | "changed_list" | "bad_commit" | "missing_me" | "no_values" | "bad_deck" | "bad_card";
export type FairResult = { ok: true; cards: number; took: boolean } | { ok: false; problem: FairProblem; card?: string };

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(keyHex: string, text: string): Promise<DataView> {
  const bytes = Uint8Array.from(keyHex.match(/../g)!, (h) => parseInt(h, 16));
  const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new DataView(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}

const sealed = (handId: string, deck: string, position: number, card: string, salt: string) => sha256(`${handId}|${deck}|${position}|${card}|${salt}`);

/** Climbs from one card to the root. An odd one out at the end of a row moves up unchanged. */
async function rootFrom(leaf: string, position: number, proof: string[]): Promise<string> {
  let hash = leaf;
  let next = 0;
  for (let width = 52, i = position; width > 1; width = Math.ceil(width / 2), i = Math.floor(i / 2)) {
    if (i === width - 1 && i % 2 === 0) continue;
    const beside = proof[next++] ?? "";
    hash = await sha256(i % 2 === 0 ? `${hash}|${beside}` : `${beside}|${hash}`);
  }
  return next === proof.length ? hash : "wrong length";
}

async function rootOf(leaves: string[]): Promise<string> {
  let row = leaves;
  while (row.length > 1) {
    const pairs = Array.from({ length: Math.ceil(row.length / 2) }, (_, i) => row.slice(2 * i, 2 * i + 2));
    row = await Promise.all(pairs.map(([a, b]) => (b === undefined ? a! : sha256(`${a}|${b}`))));
  }
  return row[0]!;
}

/** Shuffles 0 to 51. Numbers that would make some positions likelier than others are thrown away. */
async function shuffledPositions(p: string): Promise<number[]> {
  const positions = Array.from({ length: 52 }, (_, i) => i);
  let block = await hmac(p, "positions|0");
  let used = 0;
  let blocks = 1;
  for (let last = 51; last > 0; last--) {
    const choices = last + 1;
    const limit = Math.floor(2 ** 32 / choices) * choices;
    let number;
    do {
      if (used === 32) {
        block = await hmac(p, `positions|${blocks++}`);
        used = 0;
      }
      number = block.getUint32(used);
      used += 4;
    } while (number >= limit);
    const swap = number % choices;
    [positions[last], positions[swap]] = [positions[swap]!, positions[last]!];
  }
  return positions;
}

/** What this browser saw before it gave away its number. From then on, none of it may change. */
export interface Promised {
  roots: FairRecord["roots"];
  order: string[];
  commits: Record<string, string>;
}

/** This browser's part in the shuffle. */
export interface MyPart {
  player: string;
  value: string;
  promised: Promised;
}

/** Every card this browser was shown, and where it was shown. */
export interface CardsSeen {
  mine: { player: string; cards: SeenCard[] } | null;
  board: SeenCard[];
  shown: Record<string, SeenCard[]>;
  /** The second run of the board, if there was one. */
  board2?: SeenCard[];
  /** Cards that would have come, turned over after an early end. */
  rabbit?: SeenCard[];
}

const same = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

/**
 * Checks one hand. Without `part` it still proves the decks and the places, but not that anyone
 * independent took part in the shuffle, and `took` says so.
 */
export async function checkHand(fair: FairRecord, part: MyPart | null, seen: CardsSeen): Promise<FairResult> {
  const { handId, roots, order, commits, values, unused } = fair;

  // Nothing may differ from what was on the table when this phone gave away its number. Otherwise
  // someone could add a number, or move a player, after seeing everyone else's.
  if (part) {
    const { promised, player, value } = part;
    if (promised.roots.A !== roots.A || promised.roots.B !== roots.B) return { ok: false, problem: "changed_decks" };
    if (!same(promised.commits, commits) || promised.order.join() !== order.join()) return { ok: false, problem: "changed_list" };
    if (values[player] !== value) return { ok: false, problem: "missing_me" };
  }
  const taking = order.filter((id) => commits[id] !== undefined);
  if (taking.length === 0 || taking.length !== Object.keys(commits).length || new Set(order).size !== order.length) return { ok: false, problem: "no_values" };
  for (const id of taking) {
    if ((await sha256(values[id] ?? "")) !== commits[id]) return { ok: false, problem: "bad_commit" };
  }

  const p = await sha256([roots.A, roots.B, handId, ...taking.map((id) => values[id]!)].join("|"));
  const deck = parseInt(p[0]!, 16) < 8 ? "A" : "B";
  const other = deck === "A" ? "B" : "A";

  const leaves = await Promise.all(unused.cards.map((card, i) => sealed(handId, other, i, card, unused.salts[i]!)));
  if (new Set(unused.cards).size !== 52 || !unused.cards.every((c) => /^[2-9TJQKA][shdc]$/.test(c)) || (await rootOf(leaves)) !== roots[other]) {
    return { ok: false, problem: "bad_deck" };
  }

  // Each card must come from exactly the place that belongs to its player, or to the board.
  const places: [SeenCard, number | undefined][] = seen.board.map((c, i) => [c, i < 5 ? boardStart(fair) + i : undefined]);
  seen.board2?.forEach((c, i) => places.push([c, i < 5 ? boardStart(fair) + 5 + i : undefined]));
  seen.rabbit?.forEach((c, i) => places.push([c, seen.board.length + i < 5 ? boardStart(fair) + seen.board.length + i : undefined]));
  const hands = Object.entries(seen.shown);
  if (seen.mine) hands.push([seen.mine.player, seen.mine.cards]);
  for (const [player, two] of hands) two.forEach((c, i) => places.push([c, dealtTo(fair, player)[i]]));

  const positions = await shuffledPositions(p);
  const byPlace = new Map<number, string>();
  for (const [{ dealt, card, salt, proof }, place] of places) {
    const bad = { ok: false, problem: "bad_card", card } as const;
    if (place === undefined || dealt !== place) return bad;
    const position = positions[place]!;
    if ((await rootFrom(await sealed(handId, deck, position, card, salt), position, proof)) !== roots[deck]) return bad;
    // A player's own cards may also be on show. Then both must be the same card.
    if (byPlace.has(place) && byPlace.get(place) !== card) return bad;
    byPlace.set(place, card);
  }
  if (new Set(byPlace.values()).size !== byPlace.size) return { ok: false, problem: "bad_card" };
  return { ok: true, cards: byPlace.size, took: part !== null };
}

/** Which cards of the deal belong to a player, and which to the board. */
export const dealtTo = (fair: Pick<FairRecord, "order">, player: string): number[] => {
  const i = fair.order.indexOf(player);
  return i < 0 ? [] : [i, fair.order.length + i];
};
export const boardStart = (fair: Pick<FairRecord, "order">) => fair.order.length * 2;

export const chooseNumber = (): string => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const commitTo = (value: string): Promise<string> => sha256(value);
