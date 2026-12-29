import { z } from "zod";
import { MAX_CHIPS, MAX_PLAYERS } from "../engine/engine";
import type { Award, Style } from "../stats/tally";
import { TABLE_MODES, THROWS, type TableMode, type Throw } from "./config";
import type { FairRecord, SeenCard } from "../cards/fair";
import type { GameEvent, GameState, Problem } from "../engine/types";

export type { TableMode };

const id = z.string().min(1).max(64);
const chips = z.int().min(0).max(MAX_CHIPS);
const blinds = z.strictObject({ smallBlind: chips, bigBlind: chips, ante: chips });
const seats = z.array(id).min(1).max(MAX_PLAYERS);
const pot = z.int().min(0).max(MAX_PLAYERS);

export const NewGameBody = z.strictObject({
  mode: z.enum(TABLE_MODES),
  /** With own phones this is just the host. Everyone else joins by themselves. */
  players: seats,
  firstDealer: id,
  buyIn: chips,
  blinds,
  place: z.string().max(1000),
  /** Blinds rise every so many minutes. Null for an ordinary game. */
  tournament: z.strictObject({ minutes: z.int().min(1).max(60), rebuys: z.boolean() }).nullable(),
  straddles: z.boolean(),
  /** Ask about running it twice whenever players are all-in. */
  twice: z.boolean(),
  /** Online only. Off when everyone sits in one room, where it would only echo. */
  voice: z.boolean(),
});
export type NewGameBody = z.infer<typeof NewGameBody>;

const hex = (length: number) => z.string().regex(new RegExp(`^[0-9a-f]{${length}}$`));
const seenCard = z.strictObject({ dealt: z.int().min(0).max(51), card: z.string().regex(/^[2-9TJQKA][shdc]$/), salt: hex(32), proof: z.array(hex(64)).max(6) });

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
  z.strictObject({ type: z.literal("startVote"), kind: z.enum(["absent", "kick", "leave", "bounty"]), player: id }),
  z.strictObject({ type: z.literal("ballot"), vote: z.int(), yes: z.boolean() }),
  z.strictObject({ type: z.literal("nudge"), player: id }),
  z.strictObject({ type: z.literal("pause"), on: z.boolean() }),
  /** After a hand: turning over your own cards, with their proofs. The table no longer has them by then. */
  z.strictObject({ type: z.literal("show"), cards: z.array(seenCard).length(2) }),
  z.strictObject({ type: z.literal("straddle"), player: id, on: z.boolean() }),
  /** Zero turns them off. Otherwise everyone affected has to agree, except with one phone. */
  z.strictObject({ type: z.enum(["bomb", "bounty"]), amount: chips }),
  z.strictObject({ type: z.literal("claimBounty"), player: id }),
  z.strictObject({ type: z.literal("runTwice") }),
  z.strictObject({ type: z.literal("answer"), offer: z.int(), yes: z.boolean() }),
  z.strictObject({ type: z.literal("rabbit") }),
  z.strictObject({ type: z.literal("throw"), at: id, what: z.enum(THROWS) }),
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

/** What a phone sends over the live connection while a hand is being dealt. */
export const SealMessage = z.strictObject({ type: z.enum(["commit", "reveal"]), handId: z.uuid(), value: hex(64) });
export type SealMessage = z.infer<typeof SealMessage>;

const description = z.strictObject({ type: z.enum(["offer", "answer"]), sdp: z.string().max(12_000) });
const candidate = z.strictObject({ candidate: z.string().max(1000), sdpMid: z.string().max(50).nullable(), sdpMLineIndex: z.int().min(0).max(50).nullable(), usernameFragment: z.string().max(300).nullable() });
/** Passed on between two browsers that want to talk directly. The table does not look inside. */
export const VoiceMessage = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("voice"), on: z.boolean(), muted: z.boolean() }),
  z.strictObject({ type: z.literal("voiceSignal"), to: id, signal: z.strictObject({ description: description.optional(), candidate: candidate.optional() }) }),
]);
export type VoiceMessage = z.infer<typeof VoiceMessage>;
export type VoiceSignal = Extract<VoiceMessage, { type: "voiceSignal" }>["signal"];

export interface VoiceMember {
  id: string;
  /** When this connection joined. A new number means everyone has to connect to them afresh. */
  since: number;
  muted: boolean;
}

export type VoteKind = "absent" | "kick" | "leave" | "bounty";
export type OfferKind = "bomb" | "bounty" | "twice";

export type LogEvent =
  | GameEvent
  | { type: "start"; buyIn: number; smallBlind: number; bigBlind: number; ante: number }
  | { type: "undo"; undone: GameEvent }
  | { type: "takeover" | "host" | "voteCancelled"; player: string }
  | { type: "voteStarted"; kind: VoteKind; player: string }
  | { type: "vote"; kind: VoteKind; player: string; passed: boolean; yes: number; voters: number }
  | { type: "disagreed" | "pause" | "resume" | "noDeal" }
  | { type: "board" | "board2" | "rabbit"; cards: string[] }
  | { type: "offer"; kind: OfferKind; amount: number }
  | { type: "offerDropped"; kind: OfferKind }
  | { type: "show"; player: string; cards: string[] }
  /** A phone stopped answering while the cards were being dealt, so everything started again without it. */
  | { type: "redeal" | "leftOut"; player: string }
  /** Someone sat down or got up during the shuffle, so it had to start again. */
  | { type: "playersChanged" };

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
  /** Number in the built-in set, or 0. */
  avatar: number;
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

/** Something that needs a yes from everyone it affects. */
export interface Offer {
  id: number;
  kind: OfferKind;
  amount: number;
  asked: string[];
  yes: string[];
  endsAt: number;
}

export interface ClockView {
  /** Counted from 1. */
  level: number;
  minutes: number;
  /** When the blinds go up, or null while the clock stands still. */
  nextAt: number | null;
}

/** The decks are sealed and the phones are choosing the shuffle. Takes a moment. */
export interface SealView {
  handId: string;
  roots: { A: string; B: string };
  order: string[];
  asked: string[];
  stage: "commit" | "reveal";
  /** Sent once all of them are in. */
  commits: Record<string, string>;
}

export interface CardsView {
  fair: FairRecord;
  board: SeenCard[];
  /** The second run's own cards, after "run it twice". */
  board2: SeenCard[];
  /** Cards that would have come, if someone asked. */
  rabbit: SeenCard[];
  /** Cards turned face up for everyone. */
  shown: Record<string, SeenCard[]>;
  /** The viewer's own cards, while the hand lasts. */
  mine: SeenCard[] | null;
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
  /** Voice chat is possible at this table. */
  voice: boolean;
  offer: Offer | null;
  clock: ClockView | null;
  /** Cards that would have come can still be turned over. */
  mayRabbit: boolean;
  /** Players who have already said who won this pot. */
  chosen: string[];
  /** The last answers did not match, so everyone is asked again. */
  disagreed: boolean;
  seal: SealView | null;
  /** The current hand's cards, or the last one's. Null when people use real cards. */
  cards: CardsView | null;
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
export type LiveMessage = { type: "game"; game: TableView } | { type: "chat"; messages: ChatMessage[] } | { type: "nudge"; by: string } | { type: "throw"; by: string; at: string; what: Throw } | { type: "voice"; members: VoiceMember[] } | { type: "voiceSignal"; from: string; signal: VoiceSignal };

/** One finished hand, as kept for later. Only cards that everyone saw. */
export interface HandRecord {
  number: number;
  at: number;
  mode: TableMode;
  button: string;
  /** Everyone at the table, with their chips before the hand and what they had bought by then. */
  seats: { id: string; stack: number; boughtIn: number }[];
  /** Who was dealt in. */
  dealt: string[];
  events: LogEvent[];
  cards: Omit<CardsView, "mine"> | null;
}

/** What everyone may know about how a game went. */
export interface GameSummary {
  hands: number;
  biggestPot: number;
  awards: Award[];
}

export interface PlayerStats {
  biggestPot: number;
  /** Null when the player keeps it private. */
  style: Style | null;
}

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
  | "too_fast"
  | "nobody_here"
  | "bad_cards"
  | "offer_open"
  | "offer_over";
