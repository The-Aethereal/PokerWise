import { z } from "zod";
import { MAX_CHIPS, MAX_PLAYERS } from "../engine/engine";
import type { GameEvent, GameState, Problem } from "../engine/types";

export type TableMode = "real-cards-one-phone" | "real-cards-own-phones";

const id = z.string().min(1).max(64);
const chips = z.int().min(0).max(MAX_CHIPS);
const blinds = z.strictObject({ smallBlind: chips, bigBlind: chips, ante: chips });
const seats = z.array(id).min(1).max(MAX_PLAYERS);
const pot = z.int().min(0).max(MAX_PLAYERS);

export const NewGameBody = z.strictObject({
  mode: z.enum(["real-cards-one-phone", "real-cards-own-phones"]),
  /** With own phones this is just the host. Everyone else joins by themselves. */
  players: seats,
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
  z.strictObject({ type: z.literal("award"), pot, winners: seats }),
  z.strictObject({ type: z.literal("rebuy"), player: id, amount: chips }),
  z.strictObject({ type: z.enum(["sitOut", "sitIn", "back", "leave"]), player: id }),
  z.strictObject({ type: z.literal("blinds"), blinds }),
  z.strictObject({ type: z.literal("join"), player: id, after: id }),
  z.strictObject({ type: z.literal("order"), players: seats, firstDealer: id }),
  z.strictObject({ type: z.literal("end") }),
  z.strictObject({ type: z.literal("undo") }),
  /** Own phones: what this player says about who won. */
  z.strictObject({ type: z.literal("claim"), pot, winners: seats }),
  z.strictObject({ type: z.literal("startVote"), kind: z.enum(["absent", "kick", "leave"]), player: id }),
  z.strictObject({ type: z.literal("ballot"), vote: z.int(), yes: z.boolean() }),
  z.strictObject({ type: z.literal("nudge"), player: id }),
  z.strictObject({ type: z.literal("pause"), on: z.boolean() }),
  z.strictObject({ type: z.literal("chat"), text: z.string().max(1000) }),
]);
export type TableCommand = z.infer<typeof command>;

export const CommandBody = z.strictObject({
  /** Unique per tap, so a resend does nothing extra. */
  id: z.uuid(),
  /** Which moment of the hand the player was looking at. Moves meant for another moment are refused. */
  turn: z.int().min(0),
  command,
});
export type CommandBody = z.infer<typeof CommandBody>;

export type VoteKind = "absent" | "kick" | "leave";

export type LogEvent =
  | GameEvent
  | { type: "start"; buyIn: number; smallBlind: number; bigBlind: number; ante: number }
  | { type: "undo"; undone: GameEvent }
  | { type: "takeover" | "host" | "voteCancelled"; player: string }
  | { type: "voteStarted"; kind: VoteKind; player: string }
  | { type: "vote"; kind: VoteKind; player: string; passed: boolean; yes: number; voters: number }
  | { type: "disagreed" | "pause" | "resume" };

export interface LogEntry {
  seq: number;
  at: number;
  /** Who entered it. */
  by: string;
  events: LogEvent[];
}

export interface PlayerName {
  realName: string;
  nickname: string | null;
}

export interface Vote {
  id: number;
  kind: VoteKind;
  player: string;
  /** Everyone who may vote, fixed when it starts. */
  voters: string[];
  yes: string[];
  no: string[];
  endsAt: number;
}

export interface TableView {
  mode: TableMode;
  code: string | null;
  /** Goes up with every change, so an older picture never replaces a newer one. */
  version: number;
  /** Goes up with every move in a hand. */
  turn: number;
  startedAt: number;
  state: GameState;
  undoSteps: number;
  operatorId: string;
  names: Record<string, PlayerName>;
  /** When the current player's turn began. */
  turnSince: number;
  /** Players without a live connection, and since when. Only kept with own phones. */
  gone: Record<string, number>;
  paused: boolean;
  vote: Vote | null;
  /** Players who have already said who won this pot. */
  chosen: string[];
  /** The last answers did not match, so everyone is asked again. */
  disagreed: boolean;
  /** The server's clock, so phones with a wrong one still count correctly. */
  now: number;
}

export interface GameView extends TableView {
  id: string;
}

export interface ChatMessage {
  seq: number;
  at: number;
  by: string;
  text: string;
}

/** What a table sends to the phones watching it. */
export type LiveMessage = { type: "game"; game: TableView } | { type: "chat"; messages: ChatMessage[] } | { type: "nudge"; by: string };

export interface Member extends PlayerName {
  id: string;
  playing: boolean;
}

export type GameProblem =
  | Problem
  | "stale"
  | "not_operator"
  | "not_host"
  | "not_seated"
  | "already_playing"
  | "already_running"
  | "no_semester"
  | "bad_text"
  | "paused"
  | "vote_open"
  | "vote_over"
  | "too_soon"
  | "too_fast";
