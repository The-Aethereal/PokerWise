/** This phone's part in the shuffle, and its check of every hand. */
import { useCallback, useEffect, useRef, useState } from "react";
import { checkHand, chooseNumber, commitTo, type CardsSeen, type FairProblem, type FairResult, type Promised } from "../../cards/check";
import type { SeenCard } from "../../cards/fair";
import type { CardsView } from "../../shared/games";
import { keepOwnCards } from "../learn/ownCards";
import type { GameControl } from "./useGame";

/** What this phone chose, and what it was shown before giving that away. Kept through a refresh. */
interface Part {
  handId: string;
  value: string;
  /** Set just before revealing. Only then does the phone's number count. */
  promised: Promised | null;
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

export interface Failure {
  hand: number;
  problem: FairProblem;
}

export interface FairPlay {
  /** Undefined while checking. */
  result: FairResult | undefined;
  /** Every hand of this game that failed, until the player has seen the warning. A new hand does not hide it. */
  failures: Failure[];
  dismiss: () => void;
  /** The player's own cards. The table forgets them when the hand ends, but the phone does not. */
  mine: SeenCard[] | null;
}

export function useFairPlay(control: GameControl | null, me: string | null): FairPlay {
  const seal = control?.game.seal ?? null;
  const cards = control?.game.cards ?? null;
  const say = control?.say;

  // Runs on every message from the table, so an answer lost to a refresh or a weak signal is sent again.
  useEffect(() => {
    if (!seal || !me || !say || !seal.asked.includes(me)) return;
    const part = partFor(seal.handId) ?? { handId: seal.handId, value: chooseNumber(), promised: null };
    keep(part);
    void commitTo(part.value).then((promise) => {
      if (seal.stage === "commit") {
        if (!part.promised) say({ type: "commit", handId: seal.handId, value: promise });
        return;
      }
      if (seal.commits[me] !== promise) return; // not my promise, for example from another tab
      const promised: Promised = { roots: seal.roots, order: seal.order, commits: seal.commits };
      // Having given the number away for one list, never give it away for a different one.
      if (part.promised && JSON.stringify(part.promised) !== JSON.stringify(promised)) return;
      keep({ ...part, promised });
      say({ type: "reveal", handId: seal.handId, value: part.value });
    });
  }, [seal, me, say]);

  const own = useRef<{ handId: string; cards: SeenCard[] } | null>(null);
  const hand = control?.game.state.handNumber ?? 0;
  const game = control?.game.id;
  const handId = cards?.fair.handId;
  useEffect(() => {
    if (game && cards?.mine) keepOwnCards(game, hand, cards.mine);
  }, [game, hand, handId]);
  if (cards?.mine) own.current = { handId: cards.fair.handId, cards: cards.mine };
  const mine = own.current && own.current.handId === handId ? own.current.cards : null;

  const [checked, setChecked] = useState<{ key: string; result: FairResult } | null>(null);
  const [failures, setFailures] = useState<Failure[]>([]);
  // Everything that is on show, so a card that quietly changes is checked again.
  const key = cards ? JSON.stringify([cards.fair, cards.board, cards.board2, cards.rabbit, cards.shown, mine]) : "";
  useEffect(() => {
    if (!cards) return;
    void checkCards(cards, mine, me).then((result) => {
      setChecked((old) => (old && old.key === key ? old : { key, result }));
      // Kept even if the next hand has begun in the meantime.
      if (!result.ok) setFailures((old) => (old.some((f) => f.hand === hand) ? old : [...old, { hand, problem: result.problem }]));
    });
  }, [key]);
  const dismiss = useCallback(() => setFailures([]), []);
  return { result: checked?.key === key ? checked.result : undefined, failures, dismiss, mine };
}

export function seenCards({ board, board2, rabbit, shown }: CardsView, mine: SeenCard[] | null, me: string | null): CardsSeen {
  return { mine: me && mine ? { player: me, cards: mine } : null, board, board2, rabbit, shown };
}

export function checkCards(cards: CardsView, mine: SeenCard[] | null, me: string | null): Promise<FairResult> {
  const { fair } = cards;
  const part = partFor(fair.handId);
  const took = me && part?.promised ? { player: me, value: part.value, promised: part.promised } : null;
  return checkHand(fair, took, seenCards(cards, mine, me)).catch(() => ({ ok: false, problem: "bad_card" }) as const);
}
