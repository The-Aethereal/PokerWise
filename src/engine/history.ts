/** Undo for games where people type in what happened at a real table. */
import { apply } from "./engine";
import { RuleError, type Command, type GameEvent, type GameState } from "./types";

export const MAX_UNDO = 10;

const LASTING = new Set<Command["type"]>(["join", "unseat", "order", "away", "back", "leave"]);

interface Step {
  before: GameState;
  /** What the step did, so the log can say what was taken back. */
  event: GameEvent;
}

export interface Recorded {
  state: GameState;
  past: Step[];
}

export function record({ state, past }: Recorded, command: Command): { next: Recorded; events: GameEvent[] } {
  const { state: after, events } = apply(state, command);
  if (LASTING.has(command.type)) {
    // Who is at the table is not something to undo, so it is changed in every earlier step too.
    return { next: { state: after, past: past.map((s) => ({ ...s, before: applyIfPossible(s.before, command) })) }, events };
  }
  if (command.type === "end") return { next: { state: after, past: [] }, events };
  // During a hand, undo reaches back into the hand just finished. Between hands, only that one.
  const oldest = after.phase === "between" ? after.handNumber : after.handNumber - 1;
  const steps = [...past, { before: state, event: events[0]! }].filter(
    ({ before, event }) => before.handNumber >= oldest || (event.type === "dealt" && event.hand === oldest),
  );
  return { next: { state: after, past: steps.slice(-MAX_UNDO) }, events };
}

/** Earlier steps can differ, for example when someone was already away then. */
function applyIfPossible(state: GameState, command: Command): GameState {
  try {
    return apply(state, command).state;
  } catch (error) {
    if (error instanceof RuleError) return state;
    throw error;
  }
}

export function undo({ past }: Recorded): { next: Recorded; undone: GameEvent } {
  const last = past.at(-1);
  if (!last) throw new RuleError("not_now");
  return { next: { state: last.before, past: past.slice(0, -1) }, undone: last.event };
}
