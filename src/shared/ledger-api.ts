import { z } from "zod";
import { MAX_CHIPS } from "../engine/engine";
import type { Lapsed, Person, Proposal, Stored } from "../ledger/types";
import { MAX_LEDGER_PLAYERS } from "./config";
import type { PlayerName } from "./games";

const id = z.string().min(1).max(64);
const seq = z.int().min(1);
const chips = z.int().min(0).max(MAX_CHIPS * 100);
const text = z.string().max(1000);
const rows = z.array(z.strictObject({ id, boughtIn: chips, stack: chips })).min(2).max(MAX_LEDGER_PLAYERS);
export type RowInput = z.infer<typeof rows>[number];

export const LedgerAction = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("startSemester"), name: text }),
  /** `name` is typed by hand, as confirmation. */
  z.strictObject({ type: z.literal("closeSemester"), name: text }),
  z.strictObject({ type: z.literal("appointBackup"), player: id.nullable() }),
  z.strictObject({ type: z.literal("record"), game: z.uuid(), place: text, players: rows }),
  z.strictObject({ type: z.literal("object"), result: seq, reason: text }),
  z.strictObject({ type: z.literal("withdrawObjection"), objection: seq }),
  z.strictObject({ type: z.literal("propose"), id: z.uuid(), result: seq, reason: text, players: rows }),
  z.strictObject({ type: z.literal("answer"), proposal: id, answer: z.enum(["approve", "decline", "withdraw"]) }),
]);
export type LedgerAction = z.infer<typeof LedgerAction>;

export type LedgerProblem =
  | "not_admin"
  | "semester_open"
  | "no_semester"
  | "semester_closed"
  | "wrong_name"
  | "name_taken"
  | "bad_text"
  | "still_busy"
  | "unknown_player"
  | "not_in_game"
  | "not_found"
  | "already_objected"
  | "not_zero"
  | "no_change"
  | "correction_waiting"
  | "not_affected"
  | "already_recorded"
  | "too_many";

export interface LedgerResponse {
  entries: Stored[];
  proposals: Proposal[];
  /** Recent corrections that were declined, cancelled or not answered in time. */
  lapsed: Lapsed[];
  /** Current names, for nicknames. Entries carry their own names. */
  names: Record<string, PlayerName>;
  /** Games being played now, which keep a semester from closing. Sent to admins only. */
  live: { startedAt: number; host: Person }[];
}
