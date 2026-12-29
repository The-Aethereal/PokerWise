import { z } from "zod";
import { MAX_CHIPS, MAX_PLAYERS } from "../engine/engine";
import type { GameEvent, GameState, Problem } from "../engine/types";

const id = z.string().min(1).max(64);
const chips = z.int().min(0).max(MAX_CHIPS);
const blinds = z.strictObject({ smallBlind: chips, bigBlind: chips, ante: chips });

export const NewGameBody = z.strictObject({
  players: z.array(id).min(2).max(MAX_PLAYERS),
  firstDealer: id,
  buyIn: chips,
  blinds,
  place: z.string().max(1000),
});
export type NewGameBody = z.infer<typeof NewGameBody>;

const command = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("deal") }),
  z.strictObject({ type: z.enum(["fold", "check", "call"]), player: id }),
  z.strictObject({ type: z.literal("raise"), player: id, to: chips }),
  z.strictObject({ type: z.literal("award"), pot: z.int().min(0).max(MAX_PLAYERS), winners: z.array(id).min(1).max(MAX_PLAYERS) }),
  z.strictObject({ type: z.literal("rebuy"), player: id, amount: chips }),
  z.strictObject({ type: z.enum(["sitOut", "sitIn"]), player: id }),
  z.strictObject({ type: z.literal("blinds"), blinds }),
  z.strictObject({ type: z.literal("join"), player: id, after: id }),
  z.strictObject({ type: z.literal("end") }),
  z.strictObject({ type: z.literal("undo") }),
]);
export type TableCommand = z.infer<typeof command>;

export const CommandBody = z.strictObject({
  /** Unique per tap, so a resend does nothing extra. */
  id: z.uuid(),
  /** The version the player was looking at. */
  version: z.int().min(0),
  command,
});
export type CommandBody = z.infer<typeof CommandBody>;

export type LogEvent =
  | GameEvent
  | { type: "start"; buyIn: number; smallBlind: number; bigBlind: number; ante: number }
  | { type: "undo"; undone: GameEvent }
  | { type: "takeover"; player: string };

export interface LogEntry {
  seq: number;
  at: number;
  /** Who entered it. */
  by: string;
  events: LogEvent[];
}

export interface TableView {
  version: number;
  startedAt: number;
  state: GameState;
  undoSteps: number;
}

export interface PlayerName {
  realName: string;
  nickname: string | null;
}

export interface GameView extends TableView {
  id: string;
  operatorId: string;
  names: Record<string, PlayerName>;
}

export interface Member extends PlayerName {
  id: string;
  playing: boolean;
}

export type GameProblem = Problem | "stale" | "not_operator" | "already_playing" | "already_running" | "no_semester" | "bad_text";
