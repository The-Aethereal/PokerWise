/** This phone's part in the shuffle, and its check of every hand. */
import { useEffect, useRef, useState } from "react";
import { checkHand, chooseNumber, commitTo, type FairResult } from "../../cards/check";
import type { SeenCard } from "../../cards/fair";
import type { CardsView, SealMessage } from "../../shared/games";
import type { GameControl } from "./useGame";

/** What this phone chose and saw before the cards were dealt. Kept through a refresh. */
interface Part {
  handId: string;
  value: string;
  roots: { A: string; B: string };
  /** The table listed this phone's promise, so its number has to count. */
  listed: boolean;
}

const KEY = "pokerwise.shuffle";

function read(): Part | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Part | null;
  } catch {
    return null;
  }
}

let memory: Part | null = null; // for browsers that block storage
const partFor = (handId: string) => [memory, read()].find((p) => p?.handId === handId) ?? null;
function keep(part: Part): void {
  memory = part;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(part));
  } catch {
    // The copy in memory is enough unless the page is refreshed right now.
  }
}

export interface FairPlay {
  /** Undefined while checking. */
  result: FairResult | undefined;
  /** The player's own cards. The table forgets them when the hand ends, but the phone does not. */
  mine: SeenCard[] | null;
}

export function useFairPlay(control: GameControl | null, me: string | null): FairPlay {
  const seal = control?.game.seal ?? null;
  const cards = control?.game.cards ?? null;
  const say = control?.say;

  useEffect(() => {
    if (!seal || !me || !say || !seal.asked.includes(me)) return;
    const part = partFor(seal.handId) ?? { handId: seal.handId, value: chooseNumber(), roots: seal.roots, listed: false };
    keep(part);
    void commitTo(part.value).then((promise) => {
      const send = (type: SealMessage["type"], value: string) => say({ type, handId: seal.handId, value });
      if (seal.stage === "commit") send("commit", promise);
      // Only once every promise is on the table, and only if mine is there unchanged.
      else if (seal.commits[me] === promise) {
        keep({ ...part, listed: true });
        send("reveal", part.value);
      }
    });
  }, [seal?.handId, seal?.stage, me, say]);

  const own = useRef<{ handId: string; cards: SeenCard[] } | null>(null);
  if (cards?.mine) own.current = { handId: cards.fair.handId, cards: cards.mine };
  const mine = own.current && own.current.handId === cards?.fair.handId ? own.current.cards : null;

  const [checked, setChecked] = useState<{ key: string; result: FairResult } | null>(null);
  const seen = cards ? visible(cards, mine) : [];
  const key = cards ? `${cards.fair.handId} ${seen.map((c) => c.salt).join()}` : "";
  useEffect(() => {
    if (!cards) return;
    let current = true;
    void checkCards(cards, seen, me).then((result) => current && setChecked({ key, result }));
    return () => {
      current = false;
    };
  }, [key]);
  // A failure stays visible for the rest of the hand, whatever is checked after it.
  const failed = useRef<{ handId: string; result: FairResult } | null>(null);
  if (checked && !checked.result.ok && cards) failed.current ??= { handId: cards.fair.handId, result: checked.result };
  if (failed.current && failed.current.handId !== cards?.fair.handId) failed.current = null;
  return { result: failed.current?.result ?? (checked?.key === key ? checked.result : undefined), mine };
}

export function visible({ board, shown }: CardsView, mine: SeenCard[] | null): SeenCard[] {
  const all = [...(mine ?? []), ...board, ...Object.values(shown).flat()];
  return all.filter((c, i) => all.findIndex((x) => x.dealt === c.dealt) === i);
}

export function checkCards({ fair }: CardsView, seen: SeenCard[], me: string | null): Promise<FairResult> {
  const part = partFor(fair.handId);
  return checkHand(fair, me && part?.listed ? { player: me, value: part.value, roots: part.roots } : null, seen).catch(() => ({ ok: false, problem: "bad_card" }) as const);
}
