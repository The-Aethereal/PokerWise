/** Seals, shuffles and deals. Runs only inside a table. Written separately from the browser's check. */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { FULL_DECK } from "../cards/cards";
import type { FairRecord, SeenCard } from "../cards/fair";

/** Never leaves the table, and never goes into a log. */
export interface SealedDeck {
  cards: string[];
  salts: string[];
}

export interface Sealed {
  handId: string;
  decks: { A: SealedDeck; B: SealedDeck };
  roots: { A: string; B: string };
}

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Fisher-Yates with a keyed stream of numbers. Rejection sampling keeps every order equally likely. */
export function shuffle<T>(items: readonly T[], keyHex: string, label: string): T[] {
  const result = [...items];
  const key = Buffer.from(keyHex, "hex");
  let block = Buffer.alloc(0);
  let blocks = 0;
  let used = 0;
  const next = () => {
    if (used === block.length) {
      block = createHmac("sha256", key).update(`${label}|${blocks++}`).digest();
      used = 0;
    }
    used += 4;
    return block.readUInt32BE(used - 4);
  };
  for (let last = result.length - 1; last > 0; last--) {
    const choices = last + 1;
    const limit = Math.floor(2 ** 32 / choices) * choices;
    let number = next();
    while (number >= limit) number = next();
    const swap = number % choices;
    [result[last], result[swap]] = [result[swap]!, result[last]!];
  }
  return result;
}

/** Rows of the Merkle tree, from the 52 sealed cards up to the root. */
export function treeOf(handId: string, name: "A" | "B", { cards, salts }: SealedDeck): string[][] {
  const rows = [cards.map((card, i) => sha256(`${handId}|${name}|${i}|${card}|${salts[i]}`))];
  while (rows.at(-1)!.length > 1) {
    const row = rows.at(-1)!;
    const above: string[] = [];
    for (let i = 0; i < row.length; i += 2) above.push(i + 1 < row.length ? sha256(`${row[i]}|${row[i + 1]}`) : row[i]!);
    rows.push(above);
  }
  return rows;
}

export function sealDecks(handId: string): Sealed {
  const make = (): SealedDeck => ({ cards: shuffle(FULL_DECK, randomBytes(32).toString("hex"), "deck"), salts: FULL_DECK.map(() => randomBytes(16).toString("hex")) });
  const decks = { A: make(), B: make() };
  return { handId, decks, roots: { A: treeOf(handId, "A", decks.A).at(-1)![0]!, B: treeOf(handId, "B", decks.B).at(-1)![0]! } };
}

/** Everything that will be dealt this hand. The rest of the deck is forgotten at once. */
export interface Dealt {
  holes: Record<string, SeenCard[]>;
  /** The board, then enough cards for a second one. */
  board: SeenCard[];
}

/** Whether a card really was sealed at the place this hand dealt from. */
export function isProven({ handId, roots, order, commits, values }: FairRecord, { dealt, card, salt, proof }: SeenCard): boolean {
  const { p, name } = combine(roots, handId, order, commits, values);
  const position = shuffle(FULL_DECK.map((_, i) => i), p, "positions")[dealt];
  if (position === undefined) return false;
  let hash = sha256(`${handId}|${name}|${position}|${card}|${salt}`);
  const beside = [...proof];
  for (let width = FULL_DECK.length, i = position; width > 1; width = Math.ceil(width / 2), i = Math.floor(i / 2)) {
    if (i % 2 === 0 && i === width - 1) continue;
    const next = beside.shift();
    if (next === undefined) return false;
    hash = sha256(i % 2 === 0 ? `${hash}|${next}` : `${next}|${hash}`);
  }
  return beside.length === 0 && hash === roots[name];
}

function combine(roots: FairRecord["roots"], handId: string, order: string[], commits: Record<string, string>, values: Record<string, string>) {
  const taking = order.filter((id) => commits[id] !== undefined);
  const p = sha256([roots.A, roots.B, handId, ...taking.map((id) => values[id]!)].join("|"));
  return { p, name: Buffer.from(p, "hex")[0]! < 128 ? ("A" as const) : ("B" as const) };
}

const BOARD_CARDS = 10;

export function dealCards({ handId, decks, roots }: Sealed, order: string[], commits: Record<string, string>, values: Record<string, string>): { fair: FairRecord; dealt: Dealt } {
  const { p, name } = combine(roots, handId, order, commits, values);
  const other = name === "A" ? "B" : "A";
  const positions = shuffle(FULL_DECK.map((_, i) => i), p, "positions");
  const tree = treeOf(handId, name, decks[name]);
  const card = (dealt: number): SeenCard => {
    const position = positions[dealt]!;
    const proof: string[] = [];
    for (let row = 0, i = position; row < tree.length - 1; row++, i = Math.floor(i / 2)) {
      const beside = tree[row]![i % 2 === 0 ? i + 1 : i - 1];
      if (beside !== undefined) proof.push(beside);
    }
    return { dealt, card: decks[name].cards[position]!, salt: decks[name].salts[position]!, proof };
  };
  const n = order.length;
  return {
    fair: { handId, roots, order, commits, values, unused: decks[other] },
    dealt: {
      holes: Object.fromEntries(order.map((id, i) => [id, [card(i), card(n + i)]])),
      board: Array.from({ length: BOARD_CARDS }, (_, i) => card(2 * n + i)),
    },
  };
}
