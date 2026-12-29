import { DurableObject } from "cloudflare:workers";
import { contenders, createGame, nextDealer, type NewGame } from "../engine/engine";
import { record, undo, type Recorded } from "../engine/history";
import { RuleError, type Command } from "../engine/types";
import { CHAT_MAX, WAIT } from "../shared/config";
import type { ChatMessage, CommandBody, GameProblem, LiveMessage, LogEntry, LogEvent, PlayerName, TableCommand, TableMode, TableView, Vote, VoteKind } from "../shared/games";
import { cleanText } from "../shared/nickname";

interface Saved extends Recorded {
  mode: TableMode;
  code: string | null;
  host: string;
  names: Record<string, PlayerName>;
  version: number;
  turn: number;
  startedAt: number;
  turnSince: number;
  /** Ids of recent commands, so a resend is recognised. */
  seen: string[];
  gone: Record<string, number>;
  paused: boolean;
  vote: Vote | null;
  /** Who each player says won the pot being decided. */
  claims: Record<string, string[]>;
  disagreed: boolean;
}

export interface NewTable extends NewGame {
  mode: TableMode;
  code: string | null;
  names: Record<string, PlayerName>;
}

export type CommandResult = { ok: true; view: TableView } | { ok: false; problem: GameProblem; view: TableView };

const REMEMBERED_IDS = 100;
const CHAT_KEPT = 50;
const SOCKETS_PER_PLAYER = 4;
/** Commands about one moment of a hand. They are refused when that moment has passed. */
const TIMED = new Set<TableCommand["type"]>(["deal", "fold", "check", "call", "raise", "award", "claim", "undo", "end"]);
const HOST_ONLY = new Set<TableCommand["type"]>(["order", "blinds", "undo", "end", "pause"]);
const OWN_ONLY = new Set<TableCommand["type"]>(["fold", "check", "call", "raise", "rebuy", "sitOut", "sitIn", "back", "leave"]);
const ONE_PHONE = new Set<TableCommand["type"]>(["deal", "fold", "check", "call", "raise", "award", "rebuy", "sitOut", "sitIn", "leave", "blinds", "join", "undo", "end"]);

class Refusal extends Error {
  constructor(readonly problem: GameProblem) {
    super(problem);
  }
}

/**
 * One live game. Everything is saved to storage before an answer is sent, because memory can vanish
 * between messages. The Worker says who is asking; this class decides what they may do.
 */
export class Table extends DurableObject<PokerWiseEnv> {
  /** Only for slowing people down, so losing it does no harm. */
  #recent = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: PokerWiseEnv) {
    super(ctx, env);
    // Log entries are only ever added. Undo adds an entry too.
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, by TEXT NOT NULL, events TEXT NOT NULL)");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS chat (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, by TEXT NOT NULL, text TEXT NOT NULL)");
    // Answered without waking this object, which keeps a quiet table free.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  start({ mode, code, names, ...game }: NewTable, by: string): { ok: true } | { ok: false; problem: GameProblem } {
    if (this.ctx.storage.kv.get("game")) throw new Error("this table already has a game");
    try {
      const now = Date.now();
      const saved: Saved = {
        state: createGame(game),
        past: [],
        mode,
        code,
        host: by,
        names,
        version: 0,
        turn: 0,
        startedAt: now,
        turnSince: now,
        seen: [],
        gone: mode === "real-cards-own-phones" ? { [by]: now } : {},
        paused: false,
        vote: null,
        claims: {},
        disagreed: false,
      };
      this.save(saved, by, [{ type: "start", buyIn: game.buyIn, ...game.blinds }]);
      return { ok: true };
    } catch (error) {
      if (error instanceof RuleError) return { ok: false, problem: error.problem };
      throw error;
    }
  }

  /** Clears a table whose game could not be registered. */
  async discard(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  view(): TableView {
    return viewOf(this.load());
  }

  async command({ id, turn, command }: CommandBody, by: string, name: PlayerName): Promise<CommandResult> {
    const saved = this.load();
    if (saved.seen.includes(id)) return { ok: true, view: viewOf(saved) };
    try {
      if (TIMED.has(command.type) && turn !== saved.turn) throw new Refusal("stale");
      this.slowDown(by, command.type === "chat" ? "chat" : "move", command.type === "chat" ? 5 : saved.mode === "real-cards-one-phone" ? 60 : 20); // one person taps for the whole table
      this.mayDo(saved, by, command);
      if (command.type === "join") saved.names[by === command.player ? by : command.player] ??= name;
      const events = this.carryOut(saved, by, command);
      saved.seen = [...saved.seen, id].slice(-REMEMBERED_IDS);
      this.save(saved, by, events);
    } catch (error) {
      if (error instanceof RuleError || error instanceof Refusal) return { ok: false, problem: error.problem, view: viewOf(this.load()) };
      throw error;
    }
    await this.afterChange();
    return { ok: true, view: viewOf(this.load()) };
  }

  /** The Worker has already recorded the new host in D1. */
  async setHost(player: string, event: "takeover" | "host"): Promise<void> {
    this.save({ ...this.load(), host: player }, player, [{ type: event, player }]);
    this.showEveryone();
  }

  log(): LogEntry[] {
    return this.ctx.storage.sql
      .exec<{ seq: number; at: number; by: string; events: string }>("SELECT seq, at, by, events FROM log ORDER BY seq DESC LIMIT 500")
      .toArray()
      .map((row) => ({ ...row, events: JSON.parse(row.events) as LogEvent[] }));
  }

  // ---- live connections

  /** Opens a phone's live connection. Only the Worker can reach this, and it has checked who is asking. */
  override async fetch(request: Request): Promise<Response> {
    const player = request.headers.get("x-player")!;
    const name = JSON.parse(decodeURIComponent(request.headers.get("x-name")!)) as PlayerName;
    const { 0: client, 1: server } = new WebSocketPair();
    for (const old of this.ctx.getWebSockets(player).slice(0, 1 - SOCKETS_PER_PLAYER)) old.close(1000, "replaced");
    this.ctx.acceptWebSocket(server, [player]);
    server.serializeAttachment({ player, at: Date.now() });

    const saved = this.load();
    const events: LogEvent[] = [];
    if (isSeated(saved, player)) {
      saved.names[player] = name;
      const wasGone = saved.gone[player] !== undefined;
      delete saved.gone[player];
      // Coming back before the vote ends cancels it.
      if (wasGone && saved.vote?.kind === "absent" && saved.vote.player === player) {
        saved.vote = null;
        events.push({ type: "voteCancelled", player });
      }
      this.save(saved, player, events);
    }
    send(server, { type: "chat", messages: this.chat() });
    send(server, { type: "game", game: viewOf(saved) });
    await this.afterChange();
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    await this.lost(socket);
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.lost(socket);
  }

  override async alarm(): Promise<void> {
    const saved = this.load();
    const events: LogEvent[] = [];
    let changed = false;
    // A phone that loses its signal often cannot say goodbye, so look for silence.
    for (const socket of this.ctx.getWebSockets()) {
      if (Date.now() - this.lastHeard(socket) > WAIT.silence) socket.close(1001, "silent");
    }
    if (saved.mode === "real-cards-own-phones" && saved.state.phase !== "ended") {
      for (const { id, left } of saved.state.seats) {
        if (left || saved.gone[id] !== undefined || this.isHere(id)) continue;
        saved.gone[id] = Math.max(0, ...this.ctx.getWebSockets(id).map((s) => this.lastHeard(s))) || Date.now();
        changed = true;
      }
    }
    if (saved.vote && saved.vote.endsAt <= Date.now()) {
      this.countVotes(saved, events, true);
      changed = true;
    }
    if (changed) this.save(saved, saved.host, events);
    await this.afterChange(changed);
  }

  private async lost(socket: WebSocket): Promise<void> {
    const { player } = socket.deserializeAttachment() as { player: string };
    const saved = this.load();
    if (saved.mode !== "real-cards-own-phones" || !isSeated(saved, player) || saved.gone[player] !== undefined || this.isHere(player, socket)) return;
    saved.gone[player] = this.lastHeard(socket);
    this.save(saved, player, []);
    await this.afterChange();
  }

  private isHere(player: string, except?: WebSocket): boolean {
    return this.ctx.getWebSockets(player).some((s) => s !== except && s.readyState === WebSocket.OPEN && Date.now() - this.lastHeard(s) <= WAIT.silence);
  }

  private lastHeard(socket: WebSocket): number {
    const { at } = socket.deserializeAttachment() as { at: number };
    return Math.max(at, this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0);
  }

  // ---- what people may do

  private mayDo({ mode, host, state }: Saved, by: string, c: TableCommand): void {
    if (mode === "real-cards-one-phone") {
      must(by === host, "not_operator");
      must(ONE_PHONE.has(c.type), "not_now");
      return;
    }
    if (c.type === "join") return must(c.player === by, "not_host");
    must(state.seats.some((s) => s.id === by && !s.left), "not_seated");
    if (HOST_ONLY.has(c.type)) must(by === host, "not_host");
    if (OWN_ONLY.has(c.type) && "player" in c) must(c.player === by, "not_your_turn");
    if (c.type === "deal") must(by === host || by === nextDealer(state), "not_host");
    if (c.type === "leave") must(state.handNumber === 0, "not_now"); // afterwards it takes a vote
    must(c.type !== "award", "not_now"); // the players' answers decide
  }

  private carryOut(saved: Saved, by: string, c: TableCommand): LogEvent[] {
    const events: LogEvent[] = [];
    const now = Date.now();
    switch (c.type) {
      case "undo": {
        const { next, undone } = undo(saved);
        Object.assign(saved, next);
        this.newTurn(saved);
        events.push({ type: "undo", undone });
        break;
      }
      case "claim": {
        const { state } = saved;
        const wanted = this.stillAsked(saved);
        must(wanted.includes(by), "not_now");
        const index = state.hand!.pots.findIndex((p) => !p.shares);
        must(c.pot === index, "wrong_pot");
        must(new Set(c.winners).size === c.winners.length && c.winners.every((w) => state.hand!.pots[index]!.eligible.includes(w)), "not_eligible");
        saved.claims[by] = [...c.winners].sort();
        saved.disagreed = false;
        break;
      }
      case "startVote":
        this.startVote(saved, by, c.kind, c.player, events);
        break;
      case "ballot": {
        const { vote } = saved;
        must(vote?.id === c.vote, "vote_over");
        must(vote.voters.includes(by), "not_seated");
        vote.yes = vote.yes.filter((v) => v !== by);
        vote.no = vote.no.filter((v) => v !== by);
        vote[c.yes ? "yes" : "no"].push(by);
        this.countVotes(saved, events, false);
        break;
      }
      case "nudge": {
        must(this.waitingFor(saved).includes(c.player) && saved.gone[c.player] === undefined, "not_now");
        must(now - saved.turnSince >= WAIT.nudge, "too_soon");
        this.slowDown(c.player, "nudged", 1);
        for (const socket of this.ctx.getWebSockets(c.player)) send(socket, { type: "nudge", by });
        break;
      }
      case "pause":
        must(saved.paused !== c.on, "not_now");
        saved.paused = c.on;
        saved.turnSince = now;
        events.push({ type: c.on ? "pause" : "resume" });
        break;
      case "chat": {
        const text = cleanText(c.text, CHAT_MAX);
        must(text.ok && text.value, "bad_text");
        const { seq } = this.ctx.storage.sql.exec<{ seq: number }>("INSERT INTO chat (at, by, text) VALUES (?, ?, ?) RETURNING seq", now, by, text.value).one();
        this.ctx.storage.sql.exec("DELETE FROM chat WHERE seq <= ?", seq - CHAT_KEPT);
        for (const socket of this.ctx.getWebSockets()) send(socket, { type: "chat", messages: [{ seq, at: now, by, text: text.value }] });
        break;
      }
      case "leave":
        this.takeOut(saved, c.player, events);
        break;
      default:
        must(!saved.paused || c.type === "blinds" || c.type === "end" || c.type === "join" || c.type === "sitOut" || c.type === "sitIn" || c.type === "rebuy", "paused");
        this.play(saved, c, events);
        if (c.type === "join" && saved.mode === "real-cards-own-phones" && !this.isHere(c.player)) saved.gone[c.player] = now;
    }
    this.settleClaims(saved, events);
    return events;
  }

  /** Runs one command through the rules, and notices when the hand has moved on. */
  private play(saved: Saved, command: Command, events: LogEvent[]): void {
    const moment = () => JSON.stringify([saved.state.phase, saved.state.hand]);
    const before = moment();
    const { next, events: more } = record(saved, command);
    Object.assign(saved, next);
    events.push(...more);
    if (moment() !== before) this.newTurn(saved);
  }

  private newTurn(saved: Saved): void {
    saved.turn += 1;
    saved.turnSince = Date.now();
    saved.claims = {};
    saved.disagreed = false;
    if (saved.vote?.kind === "absent") saved.vote = null; // they acted, or the hand moved on
  }

  private takeOut(saved: Saved, player: string, events: LogEvent[]): void {
    const { state } = saved;
    if (state.handNumber > 0) this.play(saved, { type: "leave", player }, events);
    else if (state.seats.length > 1) this.play(saved, { type: "unseat", player }, events);
    else this.play(saved, { type: "end" }, events); // the last one turns off the light
    delete saved.gone[player];
  }

  // ---- who won, with own phones

  /** Everyone still in the hand is asked. If nobody there can answer, the host is. */
  private stillAsked({ mode, host, state }: Saved): string[] {
    if (mode !== "real-cards-own-phones" || state.phase !== "showdown") return [];
    const players = contenders(state);
    return players.length > 0 ? players : [host];
  }

  private settleClaims(saved: Saved, events: LogEvent[]): void {
    const asked = this.stillAsked(saved);
    if (asked.length === 0 || !asked.every((id) => saved.claims[id])) return;
    const answers = new Set(asked.map((id) => JSON.stringify(saved.claims[id])));
    if (answers.size === 1) {
      const pot = saved.state.hand!.pots.findIndex((p) => !p.shares);
      this.play(saved, { type: "award", pot, winners: saved.claims[asked[0]!]! }, events);
      return;
    }
    this.newTurn(saved);
    saved.disagreed = true;
    events.push({ type: "disagreed" });
  }

  // ---- votes

  private waitingFor(saved: Saved): string[] {
    const { state, claims } = saved;
    if (state.phase === "betting") return [state.hand!.toAct!];
    return this.stillAsked(saved).filter((id) => !claims[id]);
  }

  private startVote(saved: Saved, by: string, kind: VoteKind, player: string, events: LogEvent[]): void {
    must(!saved.vote, "vote_open");
    const seat = saved.state.seats.find((s) => s.id === player);
    must(seat && !seat.left, "unknown_player");
    must(kind === "leave" ? by === player : by !== player, "not_now");
    const now = Date.now();
    if (kind === "absent") {
      must(this.waitingFor(saved).includes(player) && !saved.paused, "not_now");
      const goneSince = saved.gone[player];
      const playersLeft = saved.state.seats.filter((s) => s.dealtIn && !s.folded).length;
      const ready = goneSince === undefined ? saved.turnSince + WAIT.idle : Math.max(goneSince, saved.turnSince) + (playersLeft === 2 ? WAIT.goneHeadsUp : WAIT.gone);
      must(now >= ready, "too_soon");
    }
    const voters = saved.state.seats.filter((s) => s.id !== player && !s.left && saved.gone[s.id] === undefined).map((s) => s.id);
    saved.vote = { id: saved.version + 1, kind, player, voters, yes: voters.includes(by) ? [by] : [], no: [], endsAt: now + WAIT.vote };
    events.push({ type: "voteStarted", kind, player });
    this.countVotes(saved, events, false);
  }

  /** Needs more than half of the voters. A tie fails. Ends early once the rest cannot change it. */
  private countVotes(saved: Saved, events: LogEvent[], timeUp: boolean): void {
    const vote = saved.vote!;
    const passed = vote.yes.length * 2 > vote.voters.length;
    const hopeless = (vote.voters.length - vote.no.length) * 2 <= vote.voters.length;
    if (!passed && !hopeless && !timeUp) return;
    saved.vote = null;
    events.push({ type: "vote", kind: vote.kind, player: vote.player, passed, yes: vote.yes.length, voters: vote.voters.length });
    if (!passed) return;
    if (vote.kind === "absent") this.play(saved, { type: "away", player: vote.player }, events);
    else this.takeOut(saved, vote.player, events);
  }

  // ---- housekeeping

  private async afterChange(show = true): Promise<void> {
    await this.replaceHost();
    if (show) this.showEveryone();
    await this.setNextAlarm();
  }

  /** The next connected player takes over when the host has left, or has been gone for two minutes. */
  private async replaceHost(): Promise<void> {
    const { mode, host, state, gone } = this.load();
    if (mode !== "real-cards-own-phones" || state.phase === "ended") return;
    const i = state.seats.findIndex((s) => s.id === host);
    const present = i >= 0 && !state.seats[i]!.left;
    if (present && !(gone[host] !== undefined && Date.now() - gone[host] >= WAIT.host)) return;
    for (const { id, left } of [...state.seats.slice(i + 1), ...state.seats.slice(0, Math.max(i, 0))]) {
      if (left || gone[id] !== undefined) continue;
      try {
        await this.env.DB.prepare("UPDATE games SET operator_id = ? WHERE id = ?").bind(id, this.ctx.id.name!).run();
      } catch {
        continue; // already running another game
      }
      this.save({ ...this.load(), host: id }, id, [{ type: "host", player: id }]);
      return;
    }
  }

  private async setNextAlarm(): Promise<void> {
    const { mode, state, vote, gone, host } = this.load();
    const times: number[] = [];
    if (mode === "real-cards-own-phones" && state.phase !== "ended" && this.ctx.getWebSockets().length > 0) {
      const now = Date.now();
      times.push(now + (state.phase === "between" ? WAIT.silence * 1.5 : WAIT.silence / 2));
      if (vote) times.push(vote.endsAt);
      if (gone[host] !== undefined) times.push(Math.max(now + 1000, gone[host] + WAIT.host));
    } else if (vote) times.push(vote.endsAt);
    const next = Math.min(...times);
    const planned = await this.ctx.storage.getAlarm();
    if (times.length > 0 && (planned === null || planned > next)) await this.ctx.storage.setAlarm(next);
  }

  private showEveryone(): void {
    const game = viewOf(this.load());
    for (const socket of this.ctx.getWebSockets()) send(socket, { type: "game", game });
  }

  private chat(): ChatMessage[] {
    return this.ctx.storage.sql.exec<{ seq: number; at: number; by: string; text: string }>("SELECT seq, at, by, text FROM chat ORDER BY seq").toArray();
  }

  private slowDown(player: string, what: "chat" | "move" | "nudged", most: number): void {
    const key = `${what} ${player}`;
    const now = Date.now();
    const recent = (this.#recent.get(key) ?? []).filter((at) => now - at < 10_000);
    must(recent.length < most, "too_fast");
    this.#recent.set(key, [...recent, now]);
  }

  private load(): Saved {
    const saved = this.ctx.storage.kv.get<Saved>("game");
    if (!saved) throw new Error("this table has no game");
    // Games started before live tables existed lack the newer fields.
    const older = { mode: "real-cards-one-phone" as const, code: null, host: "", names: {}, turn: saved.version, turnSince: saved.startedAt, gone: {}, paused: false, vote: null, claims: {}, disagreed: false };
    return { ...older, ...saved };
  }

  private save(saved: Saved, by: string, events: LogEvent[]): void {
    saved.version += 1;
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.kv.put("game", saved);
      if (events.length > 0) this.ctx.storage.sql.exec("INSERT INTO log (at, by, events) VALUES (?, ?, ?)", Date.now(), by, JSON.stringify(events));
      if (saved.state.phase === "ended") this.ctx.storage.sql.exec("DELETE FROM chat"); // talk stays at the table
    });
  }
}

const isSeated = ({ state }: Saved, player: string) => state.seats.some((s) => s.id === player && !s.left);

function send(socket: WebSocket, message: LiveMessage): void {
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // Already closed. Its close event does the rest.
  }
}

/** Starts from nothing and adds what may be seen. With real cards, all of it is public. */
function viewOf(s: Saved): TableView {
  return {
    mode: s.mode,
    code: s.code,
    version: s.version,
    turn: s.turn,
    startedAt: s.startedAt,
    state: s.state,
    undoSteps: s.past.length,
    operatorId: s.host,
    names: s.names,
    turnSince: s.turnSince,
    gone: s.gone,
    paused: s.paused,
    vote: s.vote,
    chosen: Object.keys(s.claims),
    disagreed: s.disagreed,
    now: Date.now(),
  };
}

function must(condition: unknown, problem: GameProblem): asserts condition {
  if (!condition) throw new Refusal(problem);
}
