import type { MeResponse } from "../shared/api";
import type { LedgerAction, LedgerResponse } from "../shared/ledger-api";
import type { Theme } from "../shared/config";
import type { CommandBody, GameSummary, GameView, HandRecord, LogEntry, Member, NewGameBody, PlayerStats } from "../shared/games";

/** The server answered, but said no. A lost connection throws the browser's own error instead. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    /** The game as it really stands, when the server sent it. */
    readonly game?: GameView,
  ) {
    super(code);
  }
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const init = body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const response = await fetch(path, init);
  if (!response.ok) {
    const answer = (await response.json().catch(() => ({}))) as { error?: string; game?: GameView };
    throw new ApiError(answer.error ?? "server_error", response.status, answer.game);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const loadMe = () => call<MeResponse>("/api/me");
export const saveMe = (changes: { nickname?: string; theme?: Theme; language?: string; shareStyle?: boolean; avatar?: number; cardBack?: number }) => call<MeResponse>("/api/me", "PATCH", changes);
export const signOut = () => call<void>("/auth/signout", "POST");

export const loadLedger = () => call<LedgerResponse>("/api/ledger");
export const sendLedger = (action: LedgerAction) => call<LedgerResponse>("/api/ledger", "POST", action);

export const loadMembers = async () => (await call<{ members: Member[] }>("/api/members")).members;
export const findGame = async (code: string) => (await call<{ id: string }>(`/api/join/${encodeURIComponent(code)}`)).id;
export const loadCurrentGame = async () => (await call<{ game: GameView | null }>("/api/games/current")).game;
export const loadScreen = async (token: string) => (await call<{ game: GameView | null }>(`/api/screens/${token}`)).game;
export const linkScreen = async (token: string) => (await call<{ id: string }>(`/api/screens/${encodeURIComponent(token)}`, "POST")).id;
export const loadHands = async (id: string) => (await call<{ hands: HandRecord[] }>(`/api/games/${id}/hands`)).hands;
export const loadSummary = (id: string) => call<GameSummary>(`/api/games/${id}/summary`);
export const loadStats = (player: string) => call<PlayerStats>(`/api/players/${encodeURIComponent(player)}/stats`);
export const loadVoice = async () => (await call<{ iceServers: RTCIceServer[] }>("/api/voice")).iceServers;
export const loadGame = async (id: string) => (await call<{ game: GameView }>(`/api/games/${id}`)).game;
export const loadLog = async (id: string) => (await call<{ entries: LogEntry[] }>(`/api/games/${id}/log`)).entries;
export const startGame = async (body: NewGameBody) => (await call<{ game: GameView }>("/api/games", "POST", body)).game;
export const sendCommand = async (id: string, body: CommandBody) => (await call<{ game: GameView }>(`/api/games/${id}/commands`, "POST", body)).game;
export const takeOver = async (id: string) => (await call<{ game: GameView }>(`/api/games/${id}/takeover`, "POST")).game;
