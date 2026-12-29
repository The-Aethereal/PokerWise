/**
 * The fairness check. It runs in every player's browser, on every hand, and uses nothing but the
 * browser's own SHA-256. Read it from top to bottom to see exactly what is proven.
 *
 *  1. Before the hand, the server shuffles two decks and publishes one hash (a Merkle root) of each.
 *  2. Each phone picks a secret number and sends only its hash. Then all phones reveal their numbers.
 *  3. P = SHA-256(rootA | rootB | hand id | the numbers in dealing order). Nobody can know P earlier.
 *  4. The first bit of P chooses the deck. P also shuffles the 52 positions. The first card dealt is
 *     the one at the first position, and so on: one card each, a second card each, then the board.
 *  5. The other deck is opened. It must hold 52 different cards, so a faked deck is caught half the time.
 *  6. Every card a player may see comes with a proof that it was sealed at its position.
 */
import type { FairRecord, SeenCard } from "./fair";

export type FairProblem = "changed_decks" | "bad_commit" | "missing_me" | "no_values" | "bad_deck" | "bad_card";
export type FairResult = { ok: true; cards: number } | { ok: false; problem: FairProblem; card?: string };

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

/**
 * Checks one hand. `mine` is the number this browser chose and the roots it had
 * been shown by then, if it took part. `cards` are the cards it was
 * shown: its own, the board, and any that others turned over.
 */
export async function checkHand(fair: FairRecord, mine: { player: string; value: string; roots: FairRecord["roots"] } | null, cards: SeenCard[]): Promise<FairResult> {
  const { handId, roots, order, commits, values, unused } = fair;
  const taking = order.filter((id) => commits[id] !== undefined);
  if (taking.length === 0) return { ok: false, problem: "no_values" };
  for (const id of taking) {
    if ((await sha256(values[id] ?? "")) !== commits[id]) return { ok: false, problem: "bad_commit" };
  }
  if (mine && (mine.roots.A !== roots.A || mine.roots.B !== roots.B)) return { ok: false, problem: "changed_decks" };
  if (mine && values[mine.player] !== mine.value) return { ok: false, problem: "missing_me" };

  const p = await sha256([roots.A, roots.B, handId, ...taking.map((id) => values[id]!)].join("|"));
  const deck = parseInt(p[0]!, 16) < 8 ? "A" : "B";
  const other = deck === "A" ? "B" : "A";

  const leaves = await Promise.all(unused.cards.map((card, i) => sealed(handId, other, i, card, unused.salts[i]!)));
  if (new Set(unused.cards).size !== 52 || !unused.cards.every((c) => /^[2-9TJQKA][shdc]$/.test(c)) || (await rootOf(leaves)) !== roots[other]) {
    return { ok: false, problem: "bad_deck" };
  }

  const positions = await shuffledPositions(p);
  const seen = new Set<string>();
  for (const { dealt, card, salt, proof } of cards) {
    const position = positions[dealt];
    const leaf = position === undefined ? "" : await sealed(handId, deck, position, card, salt);
    if (seen.has(card) || (await rootFrom(leaf, position ?? 0, proof)) !== roots[deck]) return { ok: false, problem: "bad_card", card };
    seen.add(card);
  }
  return { ok: true, cards: cards.length };
}

/** Which cards of the deal belong to a player, and which to the board. */
export const dealtTo = (fair: Pick<FairRecord, "order">, player: string): number[] => {
  const i = fair.order.indexOf(player);
  return i < 0 ? [] : [i, fair.order.length + i];
};
export const boardStart = (fair: Pick<FairRecord, "order">) => fair.order.length * 2;

export const chooseNumber = (): string => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const commitTo = (value: string): Promise<string> => sha256(value);
