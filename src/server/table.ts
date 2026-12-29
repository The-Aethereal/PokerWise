import { DurableObject } from "cloudflare:workers";
import { dealtTo } from "../cards/check";
import { evaluate } from "../cards/evaluator";
import type { FairRecord, SeenCard } from "../cards/fair";
import { bountyWinners, canRunTwice, contenders, createGame, dealingOrder, nextDealer, showsFirst, type NewGame } from "../engine/engine";
import { blindsAt } from "../engine/tournament";
import { record, undo, type Recorded } from "../engine/history";
import { RuleError, type Blinds, type Command, type GameState, type Street } from "../engine/types";
import { CHAT_MAX, dealsCards, WAIT } from "../shared/config";
import { SealMessage, VoiceMessage } from "../shared/games";
import type { ChatMessage, CommandBody, GameProblem, HandRecord, LiveMessage, LogEntry, LogEvent, Offer, OfferKind, PlayerName, TableCommand, TableMode, TableView, VoiceMember, Vote, VoteKind } from "../shared/games";
import { cleanText } from "../shared/nickname";
import { tallyHand, type Tallies } from "../stats/tally";
import { dealCards, isProven, sealDecks, sha256, type Dealt, type Sealed } from "./dealer";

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
  seal: Seal | null;
  cards: OpenCards | null;
  /** When the next board card is due, once nobody can bet any more. */
  runOutAt: number | null;
  /** The last hands, still open to undo. Older ones are filed in D1. */
  hands: HandLog[];
  offer: Offer | null;
  voice: boolean;
  /** Ask about running it twice whenever players are all-in. */
  asksTwice: boolean;
  clock: Clock | null;
  /** Until when the cards that would have come can be asked for. */
  rabbitUntil: number | null;
  /** How everyone has played, counted from filed hands. */
  tallies: Tallies;
}

/** A tournament's blinds. Time stands still while the game is paused. */
interface Clock {
  minutes: number;
  start: Blinds;
  /** Time played before the last pause. */
  banked: number;
  since: number | null;
}

interface Seal {
  handId: string;
  roots: Sealed["roots"];
  order: string[];
  /** Phones taking part. */
  asked: string[];
  /** Phones that let the table down in this deal. */
  dropped: string[];
  commits: Record<string, string>;
  values: Record<string, string>;
  stage: "commit" | "reveal";
  until: number;
}

/** Cards everyone may see. Hidden ones are kept apart, under the key "secret". */
interface OpenCards {
  fair: FairRecord;
  board: SeenCard[];
  board2: SeenCard[];
  rabbit: SeenCard[];
  shown: Record<string, SeenCard[]>;
}

/** Hidden cards. Read only to deal and to show players their own. Deleted when the hand ends. */
interface Secret {
  sealed?: Sealed;
  dealt?: Dealt;
}

interface HandLog extends HandRecord {
  /** How many events there were before each step, so undo can take them back. */
  marks: number[];
}

export interface NewTable extends NewGame {
  mode: TableMode;
  code: string | null;
  names: Record<string, PlayerName>;
  minutes: number;
  asksTwice: boolean;
  voice: boolean;
}

export type CommandResult = { ok: true; view: TableView; removed: string | null } | { ok: false; problem: GameProblem; view: TableView; removed: null };

const REMEMBERED_IDS = 100;
const CHAT_KEPT = 50;
const SOCKETS_PER_PLAYER = 4;
/** Commands about one moment of a hand. They are refused when that moment has passed. */
const TIMED = new Set<TableCommand["type"]>(["deal", "fold", "check", "call", "raise", "award", "claim", "undo", "end", "show", "runTwice", "claimBounty"]);
const HOST_ONLY = new Set<TableCommand["type"]>(["order", "blinds", "undo", "end", "pause"]);
const OWN_ONLY = new Set<TableCommand["type"]>(["fold", "check", "call", "raise", "rebuy", "sitOut", "sitIn", "back", "leave", "straddle"]);
const BOARD: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };
const ONE_PHONE = new Set<TableCommand["type"]>(["deal", "fold", "check", "call", "raise", "award", "rebuy", "sitOut", "sitIn", "leave", "blinds", "join", "undo", "end", "straddle", "bomb", "bounty", "claimBounty", "runTwice"]);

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
  private readonly recent = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: PokerWiseEnv) {
    super(ctx, env);
    // Log entries are only ever added. Undo adds an entry too.
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, by TEXT NOT NULL, events TEXT NOT NULL)");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS chat (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, by TEXT NOT NULL, text TEXT NOT NULL)");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS unfiled (number INTEGER PRIMARY KEY, body TEXT NOT NULL)");
    // Answered without waking this object, which keeps a quiet table free.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  start({ mode, code, names, minutes, asksTwice, voice, ...game }: NewTable, by: string): { ok: true } | { ok: false; problem: GameProblem } {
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
        gone: isLive(mode) ? { [by]: now } : {},
        paused: false,
        vote: null,
        claims: {},
        disagreed: false,
        seal: null,
        cards: null,
        runOutAt: null,
        hands: [],
        tallies: {},
        offer: null,
        asksTwice,
        voice: voice && mode === "online",
        clock: game.tournament ? { minutes, start: game.blinds, banked: 0, since: null } : null,
        rabbitUntil: null,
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

  /** What one player may see, or what everyone may when nobody is named. */
  view(player: string | null): TableView {
    return this.viewFor(this.load(), player);
  }

  async command({ id, turn, command }: CommandBody, by: string, name: PlayerName): Promise<CommandResult> {
    const saved = this.load();
    const subject = saved.vote?.player ?? null;
    let removed: string | null = null;
    if (saved.seen.includes(id)) return { ok: true, view: this.viewFor(saved, by), removed: null };
    try {
      if (TIMED.has(command.type) && turn !== saved.turn) throw new Refusal("stale");
      this.slowDown(by, command.type === "chat" ? "chat" : "move", command.type === "chat" ? 5 : saved.mode === "real-cards-one-phone" ? 60 : 20); // one person taps for the whole table
      this.mayDo(saved, by, command);
      if (command.type === "join") saved.names[by === command.player ? by : command.player] ??= name;
      const events = this.carryOut(saved, by, command);
      if (subject && !isSeated(saved, subject)) removed = subject;
      saved.seen = [...saved.seen, id].slice(-REMEMBERED_IDS);
      this.save(saved, by, events);
    } catch (error) {
      if (error instanceof RuleError || error instanceof Refusal) return { ok: false, problem: error.problem, view: this.viewFor(this.load(), by), removed: null };
      throw error;
    }
    await this.afterChange();
    return { ok: true, view: this.viewFor(this.load(), by), removed };
  }

  /** The Worker has already recorded the new host in D1. */
  async setHost(player: string, event: "takeover" | "host"): Promise<void> {
    this.save({ ...this.load(), host: player }, player, [{ type: event, player }]);
    this.showEveryone();
  }

  tallies(): Tallies {
    return this.load().tallies;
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
    const player = request.headers.get("x-player");
    const { 0: client, 1: server } = new WebSocketPair();
    if (player === null) {
      // A table screen. It belongs to nobody, so it can only ever get what everyone may see.
      this.ctx.acceptWebSocket(server, ["screen:"]);
      server.serializeAttachment({ player: null, at: Date.now() });
      send(server, { type: "game", game: this.viewFor(this.load(), null) });
      await this.setNextAlarm();
      return new Response(null, { status: 101, webSocket: client });
    }
    const name = JSON.parse(decodeURIComponent(request.headers.get("x-name")!)) as PlayerName;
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
    if (saved.voice) this.showVoice();
    send(server, { type: "chat", messages: this.chat() });
    send(server, { type: "game", game: this.viewFor(saved, player) });
    await this.afterChange();
    return new Response(null, { status: 101, webSocket: client });
  }

  /** What a phone says over the live connection: its part in the shuffle, and how to reach it for voice chat. */
  override async webSocketMessage(socket: WebSocket, text: string | ArrayBuffer): Promise<void> {
    const { player } = attachmentOf(socket);
    if (player === null || typeof text !== "string" || text.length > 16_000) return;
    const said = parseJSON(text);
    const voice = VoiceMessage.safeParse(said);
    if (voice.success) return this.passOnVoice(socket, player, voice.data);
    const message = SealMessage.safeParse(said);
    const saved = this.load();
    const { seal } = saved;
    if (!message.success || !seal || seal.handId !== message.data.handId || !seal.asked.includes(player)) return;
    const { type, value } = message.data;
    if (type === "commit" && seal.stage === "commit" && !seal.commits[player]) seal.commits[player] = value;
    // A second tab of the same player may answer too. Only the number that was promised counts.
    else if (type === "reveal" && seal.stage === "reveal" && sha256(value) === seal.commits[player]) seal.values[player] = value;
    else return;
    const events: LogEvent[] = [];
    const moved = this.continueDeal(saved, events, false);
    this.save(saved, saved.host, events);
    if (moved) await this.afterChange();
  }

  /** Who is in voice chat is only remembered on their connection, so it ends when that does. */
  private passOnVoice(socket: WebSocket, player: string, message: VoiceMessage): void {
    const saved = this.load();
    if (!saved.voice || !isSeated(saved, player) || saved.state.phase === "ended") return;
    if (message.type === "voice") {
      const { voice } = attachmentOf(socket);
      if (message.on ? voice?.muted === message.muted : !voice) return; // nothing new to tell anyone
      if (message.on) {
        try {
          this.slowDown(player, "talk", 20); // leaving is never refused
        } catch {
          return;
        }
        for (const old of this.ctx.getWebSockets(player)) if (old !== socket) setVoice(old, null);
      }
      setVoice(socket, message.on ? { muted: message.muted, since: voice?.since ?? Date.now() } : null);
      this.showVoice();
      return;
    }
    if (!attachmentOf(socket).voice) return;
    try {
      this.slowDown(player, "voice", 300);
    } catch {
      return;
    }
    for (const other of this.ctx.getWebSockets(message.to)) if (attachmentOf(other).voice) send(other, { type: "voiceSignal", from: player, signal: message.signal });
  }

  /** Whoever loses their seat, or whose game ends, stops hearing the others at once. */
  private endVoice(saved: Saved): void {
    let changed = false;
    for (const socket of this.ctx.getWebSockets()) {
      const { player, voice } = attachmentOf(socket);
      if (!voice || player === null || (saved.state.phase !== "ended" && isSeated(saved, player))) continue;
      setVoice(socket, null);
      changed = true;
    }
    if (changed) this.showVoice();
  }

  private showVoice(except?: WebSocket): void {
    const members = new Map<string, VoiceMember>();
    for (const socket of this.ctx.getWebSockets()) {
      const { player, voice } = attachmentOf(socket);
      if (socket !== except && player !== null && voice) members.set(player, { id: player, ...voice });
    }
    for (const socket of this.ctx.getWebSockets()) if (attachmentOf(socket).player !== null) send(socket, { type: "voice", members: [...members.values()] });
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    try {
      socket.close(1000, "bye"); // without an answer, the browser waits for one before it connects again
    } catch {
      // The other side is gone already.
    }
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
    if (isLive(saved.mode) && saved.state.phase !== "ended") {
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
    if (saved.offer && saved.offer.endsAt <= Date.now()) {
      this.dropOffer(saved, events);
      changed = true;
    }
    if (saved.rabbitUntil !== null && saved.rabbitUntil <= Date.now()) {
      this.forgetCards(saved);
      changed = true;
    }
    if (saved.seal && saved.seal.until <= Date.now()) {
      this.continueDeal(saved, events, true);
      changed = true;
    }
    if (saved.runOutAt !== null && saved.runOutAt <= Date.now()) {
      this.dealNextStreet(saved, events);
      changed = true;
    }
    if (changed) this.save(saved, saved.host, events);
    await this.afterChange(changed);
  }

  private async lost(socket: WebSocket): Promise<void> {
    const { player, voice } = attachmentOf(socket);
    if (player === null) return;
    if (voice) this.showVoice(socket);
    const saved = this.load();
    if (!isLive(saved.mode) || !isSeated(saved, player) || saved.gone[player] !== undefined || this.isHere(player, socket)) return;
    saved.gone[player] = this.lastHeard(socket);
    this.save(saved, player, []);
    await this.afterChange();
  }

  private isHere(player: string, except?: WebSocket): boolean {
    return this.ctx.getWebSockets(player).some((s) => s !== except && s.readyState === WebSocket.OPEN && Date.now() - this.lastHeard(s) <= WAIT.silence);
  }

  private lastHeard(socket: WebSocket): number {
    const { at } = attachmentOf(socket);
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
    if (c.type === "deal") must(dealsCards(mode) || by === host || by === nextDealer(state), "not_host"); // the app deals for anyone
    if (c.type === "undo" || c.type === "claim") must(!dealsCards(mode), "not_now");
    if (c.type === "show" || c.type === "rabbit") must(dealsCards(mode), "not_now");
    if (c.type === "claimBounty") must(false, "not_now"); // with own phones the table votes on it, and with dealt cards it is automatic
    if (c.type === "runTwice") must(mode === "real-cards-own-phones" && contenders(state).includes(by), "not_now");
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
        const hand = saved.hands.at(-1);
        if (undone.type === "dealt") saved.hands.pop();
        else if (hand) hand.events.length = hand.marks.pop() ?? hand.events.length;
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
        if (saved.clock) {
          if (c.on && saved.clock.since !== null) {
            saved.clock.banked += now - saved.clock.since;
            saved.clock.since = null;
          } else if (!c.on && saved.state.handNumber > 0) saved.clock.since = now;
        }
        if (c.on && saved.seal) {
          saved.seal = null; // someone starts the hand again after the pause
          this.ctx.storage.kv.delete("secret");
        }
        // The rest of an all-in board waits too.
        if (c.on) saved.runOutAt = null;
        else if (saved.cards && saved.state.phase === "showdown") saved.runOutAt = now + WAIT.runOut;
        break;
      case "chat": {
        const text = cleanText(c.text, CHAT_MAX);
        must(text.ok && text.value, "bad_text");
        const { seq } = this.ctx.storage.sql.exec<{ seq: number }>("INSERT INTO chat (at, by, text) VALUES (?, ?, ?) RETURNING seq", now, by, text.value).one();
        this.ctx.storage.sql.exec("DELETE FROM chat WHERE seq <= ?", seq - CHAT_KEPT);
        for (const socket of this.ctx.getWebSockets()) if (attachmentOf(socket).player !== null) send(socket, { type: "chat", messages: [{ seq, at: now, by, text: text.value }] });
        break;
      }
      case "leave":
        this.takeOut(saved, c.player, events);
        break;
      case "show":
        this.showCards(saved, by, c.cards, events);
        break;
      case "bomb":
      case "bounty":
        if (c.amount === 0 || saved.mode === "real-cards-one-phone") {
          this.play(saved, c, events); // anyone may call it off; with one phone the group agrees out loud
          break;
        }
        must(saved.state.phase === "between" && !saved.seal && !saved.state.tournament && c.amount <= saved.state.buyIn, "not_now");
        // A bomb pot concerns everyone dealt in. The bounty stays on, so it concerns the whole table.
        this.makeOffer(saved, by, c.type, c.amount, c.type === "bomb" ? dealingOrder(saved.state) : saved.state.seats.filter((s) => !s.left).map((s) => s.id), WAIT.vote, events);
        break;
      case "runTwice":
        if (saved.mode === "real-cards-one-phone") {
          this.play(saved, c, events);
          break;
        }
        must(canRunTwice(saved.state) && Object.keys(saved.claims).length === 0, "not_now");
        this.makeOffer(saved, by, "twice", 0, saved.state.seats.filter((s) => s.dealtIn && !s.folded).map((s) => s.id), WAIT.vote, events);
        break;
      case "answer":
        this.answerOffer(saved, by, c.offer, c.yes, events);
        break;
      case "rabbit": {
        const { dealt } = this.secret();
        must(saved.rabbitUntil !== null && dealt && saved.cards?.fair.order.includes(by), "not_now");
        const cards = saved.cards!;
        cards.rabbit = dealt!.board.slice(cards.board.length, 5);
        this.logCards(saved, { type: "rabbit", cards: cards.rabbit.map((x) => x.card) }, events);
        this.forgetCards(saved);
        break;
      }
      case "throw": {
        must(isSeated(saved, c.at), "unknown_player");
        this.slowDown(by, "thrown", 4);
        for (const socket of this.ctx.getWebSockets()) send(socket, { type: "throw", by, at: c.at, what: c.what });
        break;
      }
      case "deal":
        if (!dealsCards(saved.mode)) {
          must(!saved.paused, "paused");
          this.startHand(saved, events);
          break;
        }
        {
          must(!saved.paused, "paused");
          must(!saved.seal, "not_now");
          this.beginDeal(saved, [], events);
          break;
        }
      case "blinds":
        must(!saved.clock, "not_now"); // the clock decides
        this.play(saved, c, events);
        break;
      default:
        must(!saved.paused || c.type === "end" || c.type === "join" || c.type === "sitOut" || c.type === "sitIn" || c.type === "back" || c.type === "rebuy", "paused");
        this.play(saved, c, events);
        if (c.type === "join" && isLive(saved.mode) && !this.isHere(c.player)) saved.gone[c.player] = now;
    }
    this.settleClaims(saved, events);
    return events;
  }

  /** Tournament blinds go up between hands, by the time played so far. */
  private startHand(saved: Saved, events: LogEvent[]): void {
    const { clock, state } = saved;
    if (clock) {
      clock.since ??= Date.now();
      const blinds = blindsAt(clock.start, levelOf(clock));
      if (blinds.bigBlind !== state.blinds.bigBlind) this.play(saved, { type: "blinds", blinds }, events);
    }
    this.play(saved, { type: "deal" }, events);
  }

  // ---- things everyone affected has to agree to

  private makeOffer(saved: Saved, by: string, kind: OfferKind, amount: number, asked: string[], time: number, events: LogEvent[]): void {
    must(!saved.offer, "offer_open");
    must(asked.length >= 2, "need_two_players");
    saved.offer = { id: saved.version + 1, kind, amount, asked, yes: asked.includes(by) ? [by] : [], endsAt: Date.now() + time };
    events.push({ type: "offer", kind, amount });
  }

  private answerOffer(saved: Saved, by: string, id: number, yes: boolean, events: LogEvent[]): void {
    const { offer } = saved;
    must(offer?.id === id, "offer_over");
    must(offer.asked.includes(by), "not_now");
    if (!yes) return this.dropOffer(saved, events); // one no is enough
    if (!offer.yes.includes(by)) offer.yes.push(by);
    if (offer.yes.length < offer.asked.length) return;
    saved.offer = null;
    if (offer.kind === "twice") this.play(saved, { type: "runTwice" }, events);
    else if (offer.kind === "bounty") this.play(saved, { type: "bounty", amount: offer.amount }, events);
    // Whoever has sat down since was not asked, so then it does not count.
    else if (dealingOrder(saved.state).every((p) => offer.asked.includes(p))) this.play(saved, { type: "bomb", amount: offer.amount }, events);
    else events.push({ type: "offerDropped", kind: "bomb" });
  }

  private dropOffer(saved: Saved, events: LogEvent[]): void {
    const { kind } = saved.offer!;
    saved.offer = null;
    events.push({ type: "offerDropped", kind });
    // The board was waiting for the answer.
    if (kind === "twice" && saved.cards && saved.state.phase === "showdown" && !saved.paused) saved.runOutAt = Date.now() + WAIT.runOut;
  }

  /** Runs one command through the rules, and notices when the hand has moved on. */
  private play(saved: Saved, command: Command, events: LogEvent[]): void {
    const moment = () => JSON.stringify([saved.state.phase, saved.state.hand]);
    const before = moment();
    const stacks = saved.state.seats.map(({ id, stack, boughtIn }) => ({ id, stack, boughtIn }));
    const steps = saved.past.length;
    const { next, events: more } = record(saved, command);
    Object.assign(saved, next);
    if (dealsCards(saved.mode)) saved.past = []; // cards that were seen cannot be unseen, so there is no undo
    events.push(...more);
    this.keepHand(saved, command, stacks, more, saved.past.length !== steps);
    if (moment() !== before) {
      this.newTurn(saved);
      if (saved.cards) this.followCards(saved, events);
    }
  }

  private newTurn(saved: Saved): void {
    saved.turn += 1;
    saved.turnSince = Date.now();
    saved.claims = {};
    saved.disagreed = false;
    if (saved.vote?.kind === "absent" || saved.vote?.kind === "bounty") saved.vote = null; // they acted, or the hand moved on
    if (saved.offer?.kind === "twice") saved.offer = null;
  }

  private takeOut(saved: Saved, player: string, events: LogEvent[]): void {
    const { state } = saved;
    if (state.handNumber > 0) this.play(saved, { type: "leave", player }, events);
    else if (state.seats.length > 1) this.play(saved, { type: "unseat", player }, events);
    else this.play(saved, { type: "end" }, events); // the last one turns off the light
    delete saved.gone[player];
    if (saved.vote?.player === player) saved.vote = null; // nothing left to decide
    if (saved.offer?.asked.includes(player) && saved.offer.kind !== "twice") this.dropOffer(saved, events);
  }

  // ---- dealing, when the app has the cards (brief, section 7)

  private secret(): Secret {
    return this.ctx.storage.kv.get<Secret>("secret") ?? {};
  }

  /** Step 1: seal two new decks and ask every phone at the table for a number. */
  private beginDeal(saved: Saved, dropped: string[], events: LogEvent[]): void {
    must(saved.state.phase === "between", "not_now");
    const order = dealingOrder(saved.state);
    must(order.length >= 2, "need_two_players");
    const asked = order.filter((id) => this.isHere(id) && !dropped.includes(id));
    if (asked.length === 0) {
      // Without a single phone taking part, nobody could check the shuffle.
      must(dropped.length > 0, "nobody_here");
      saved.seal = null;
      this.ctx.storage.kv.delete("secret");
      events.push({ type: "noDeal" });
      return;
    }
    const sealed = sealDecks(crypto.randomUUID());
    this.ctx.storage.kv.put("secret", { sealed } satisfies Secret);
    saved.seal = { handId: sealed.handId, roots: sealed.roots, order, asked, dropped, commits: {}, values: {}, stage: "commit", until: Date.now() + WAIT.seal };
  }

  /** Steps 2 to 4. True when there is something new to show. */
  private continueDeal(saved: Saved, events: LogEvent[], timeUp: boolean): boolean {
    const seal = saved.seal!;
    if (seal.stage === "commit") {
      const committed = seal.asked.filter((id) => seal.commits[id]);
      if (committed.length < seal.asked.length && !timeUp) return false;
      const silent = seal.asked.filter((id) => !seal.commits[id]);
      if (committed.length === 0) {
        this.startAgain(saved, silent, events);
        return true;
      }
      for (const player of silent) events.push({ type: "leftOut", player });
      seal.asked = committed; // the hand goes on without a phone that never answered, but not without saying so
      seal.stage = "reveal";
      seal.until = Date.now() + WAIT.seal;
      return true;
    }
    const silent = seal.asked.filter((id) => !seal.values[id]);
    if (silent.length > 0) {
      if (!timeUp) return false;
      this.startAgain(saved, silent, events); // it saw the others' promises, so this deal must not count
      return true;
    }
    // Someone may have sat down, left or run out of chips in the meantime.
    if (JSON.stringify(dealingOrder(saved.state)) !== JSON.stringify(seal.order)) {
      events.push({ type: "playersChanged" });
      this.startAgain(saved, [], events);
      return true;
    }
    const { fair, dealt } = dealCards(this.secret().sealed!, seal.order, seal.commits, seal.values);
    this.ctx.storage.kv.put("secret", { dealt } satisfies Secret); // the rest of the deck is gone now
    saved.seal = null;
    saved.cards = { fair, board: [], board2: [], rabbit: [], shown: {} };
    saved.rabbitUntil = null;
    if (saved.offer) this.dropOffer(saved, events);
    this.startHand(saved, events);
    return true;
  }

  private startAgain(saved: Saved, silent: string[], events: LogEvent[]): void {
    const { dropped } = saved.seal!;
    for (const player of silent) events.push({ type: "redeal", player });
    try {
      this.beginDeal(saved, [...dropped, ...silent], events);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      saved.seal = null; // for example, only one player is left
      this.ctx.storage.kv.delete("secret");
      events.push({ type: "noDeal" });
    }
  }

  /** Turns over what the hand has come to: board cards, all-in hands, and in the end the winner. */
  private followCards(saved: Saved, events: LogEvent[]): void {
    const { state } = saved;
    const cards = saved.cards!;
    const { dealt } = this.secret();
    if (!dealt) return;
    if (state.phase === "betting") {
      this.openBoard(saved, dealt, BOARD[state.hand!.street], events);
      return;
    }
    if (state.phase === "showdown") {
      this.openBoard(saved, dealt, Math.max(cards.board.length, BOARD[state.hand!.street]), events);
      const live = state.seats.filter((s) => s.dealtIn && !s.folded);
      if (state.hand!.cardsToCome > 0 || live.some((s) => s.stack === 0)) for (const { id } of live) this.turnOver(saved, dealt, id, events);
      if (!this.boardsDone(saved)) {
        if (saved.asksTwice && canRunTwice(state) && cards.board.length === 5 - state.hand!.cardsToCome && !saved.offer && saved.runOutAt === null && live.every((s) => this.isHere(s.id))) {
          this.makeOffer(saved, "", "twice", 0, live.map((s) => s.id), WAIT.twice, events);
          return;
        }
        if (!saved.offer && !saved.paused) saved.runOutAt ??= Date.now() + WAIT.runOut;
      } else if (saved.runOutAt === null) this.awardPots(saved, dealt, events);
      return;
    }
    // The hand is over: what nobody saw, nobody will. Only after an early end may the board still be asked for.
    if (cards.board.length < 5 && cards.rabbit.length === 0) {
      this.ctx.storage.kv.put("secret", { dealt: { holes: {}, board: dealt.board.slice(0, 5) } } satisfies Secret);
      saved.rabbitUntil ??= Date.now() + WAIT.rabbit;
    } else this.forgetCards(saved);
  }

  private forgetCards(saved: Saved): void {
    saved.rabbitUntil = null;
    this.ctx.storage.kv.delete("secret");
  }

  private boardsDone({ state, cards }: Saved): boolean {
    return cards!.board.length === 5 && (!state.hand!.twice || cards!.board2.length === state.hand!.cardsToCome);
  }

  private dealNextStreet(saved: Saved, events: LogEvent[]): void {
    const { dealt } = this.secret();
    saved.runOutAt = null;
    if (!dealt || saved.state.phase !== "showdown") return;
    const { board, board2 } = saved.cards!;
    if (board.length < 5) this.openBoard(saved, dealt, board.length === 0 ? 3 : board.length + 1, events);
    else {
      // The second run starts from the cards that lay there when the betting ended.
      const more = dealt.board.slice(5 + board2.length, 5 + (board2.length === 0 && saved.state.hand!.cardsToCome === 5 ? 3 : board2.length + 1));
      board2.push(...more);
      this.logCards(saved, { type: "board2", cards: more.map((c) => c.card) }, events);
    }
    if (this.boardsDone(saved)) this.awardPots(saved, dealt, events);
    else saved.runOutAt = Date.now() + WAIT.runOut;
  }

  private openBoard(saved: Saved, dealt: Dealt, count: number, events: LogEvent[]): void {
    const { board } = saved.cards!;
    if (count <= board.length) return;
    const more = dealt.board.slice(board.length, count);
    board.push(...more);
    this.logCards(saved, { type: "board", cards: more.map((c) => c.card) }, events);
  }

  private turnOver(saved: Saved, dealt: Dealt, player: string, events: LogEvent[]): void {
    const { shown } = saved.cards!;
    if (shown[player]) return;
    shown[player] = dealt.holes[player]!;
    this.logCards(saved, { type: "show", player, cards: shown[player].map((c) => c.card) }, events);
  }

  /** The best hand among the eligible wins each pot. Whoever must show, shows; the rest may choose later. */
  private awardPots(saved: Saved, dealt: Dealt, events: LogEvent[]): void {
    const { board, board2 } = saved.cards!;
    const second = [...board.slice(0, 5 - saved.state.hand!.cardsToCome), ...board2];
    const strength = (id: string, run: 1 | 2) => evaluate([...dealt.holes[id]!, ...(run === 1 ? board : second)].map((c) => c.card));
    this.turnOver(saved, dealt, showsFirst(saved.state)!, events);
    while (saved.state.phase === "showdown") {
      const pot = saved.state.hand!.pots.findIndex((p) => !p.shares);
      const { eligible, board: run = 1 } = saved.state.hand!.pots[pot]!;
      const best = Math.max(...eligible.map((id) => strength(id, run)));
      const winners = eligible.filter((id) => strength(id, run) === best);
      for (const id of winners) this.turnOver(saved, dealt, id, events);
      const cards = saved.cards;
      saved.cards = null; // this loop decides, so nothing should react to each award
      this.play(saved, { type: "award", pot, winners }, events);
      saved.cards = cards;
    }
    this.followCards(saved, events);
    this.payBounty(saved, events);
  }

  /** Winning with seven-two and showing it collects the bounty by itself. */
  private payBounty(saved: Saved, events: LogEvent[]): void {
    const lucky = bountyWinners(saved.state).find((id) => {
      const ranks = saved.cards?.shown[id]?.map((c) => c.card[0]).sort().join("");
      return ranks === "27";
    });
    if (lucky) this.play(saved, { type: "claimBounty", player: lucky }, events);
  }

  /** The table has already forgotten these cards, so the player's own phone brings them, with proof. */
  private showCards(saved: Saved, player: string, seen: SeenCard[], events: LogEvent[]): void {
    const { cards, state } = saved;
    must(cards && state.phase === "between" && !cards.shown[player], "not_now");
    const places = dealtTo(cards.fair, player);
    must(places.length === 2 && seen.every((c, i) => c.dealt === places[i] && isProven(cards.fair, c)), "bad_cards");
    cards.shown[player] = seen;
    this.logCards(saved, { type: "show", player, cards: seen.map((c) => c.card) }, events);
    this.payBounty(saved, events);
  }

  private logCards(saved: Saved, event: LogEvent, events: LogEvent[]): void {
    events.push(event);
    saved.hands.at(-1)?.events.push(event);
    if (saved.hands.length > 0) saved.hands.at(-1)!.cards = saved.cards;
  }

  // ---- keeping finished hands

  private keepHand(saved: Saved, command: Command, stacks: HandRecord["seats"], more: LogEvent[], stepAdded: boolean): void {
    if (command.type === "deal") {
      saved.hands.push({ number: saved.state.handNumber, at: Date.now(), mode: saved.mode, button: saved.state.button, seats: stacks, dealt: saved.state.seats.filter((s) => s.dealtIn || more.some((e) => "player" in e && e.player === s.id && e.type !== "dealt")).map((s) => s.id), events: more, cards: saved.cards, marks: [] });
      this.fileHands(saved, 2); // undo can still reach the hand before this one
      return;
    }
    const hand = saved.hands.at(-1);
    if (command.type === "end") this.fileHands(saved, 0);
    else if (hand) {
      if (stepAdded) hand.marks.push(hand.events.length);
      hand.events.push(...more);
    }
  }

  private fileHands(saved: Saved, keep: number): void {
    while (saved.hands.length > keep) {
      const { marks: _, ...hand } = saved.hands.shift()!;
      saved.tallies = tallyHand(saved.tallies, hand);
      this.ctx.storage.sql.exec("INSERT OR REPLACE INTO unfiled (number, body) VALUES (?, ?)", hand.number, JSON.stringify(hand));
    }
  }

  /** Moves finished hands to D1. Whatever fails stays here and is tried again after the next change. */
  private async sendHands(): Promise<void> {
    const waiting = this.ctx.storage.sql.exec<{ number: number; body: string }>("SELECT number, body FROM unfiled ORDER BY number LIMIT 20").toArray();
    if (waiting.length === 0) return;
    try {
      await this.env.DB.batch(waiting.map((h) => this.env.DB.prepare("INSERT OR REPLACE INTO hands (game_id, number, body) VALUES (?, ?, ?)").bind(this.ctx.id.name!, h.number, h.body)));
      for (const h of waiting) this.ctx.storage.sql.exec("DELETE FROM unfiled WHERE number = ?", h.number);
    } catch (error) {
      console.warn(JSON.stringify({ event: "hands_waiting", message: (error as Error).message }));
    }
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
    must(kind === "leave" || kind === "bounty" ? by === player : by !== player, "not_now");
    if (kind === "bounty") must(saved.mode === "real-cards-own-phones" && bountyWinners(saved.state).includes(player), "not_now");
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
    else if (vote.kind === "bounty") this.play(saved, { type: "claimBounty", player: vote.player }, events);
    else this.takeOut(saved, vote.player, events);
  }

  // ---- housekeeping

  private async afterChange(show = true): Promise<void> {
    await this.replaceHost();
    if (show) this.showEveryone();
    await this.setNextAlarm();
    await this.sendHands();
  }

  /** The next connected player takes over when the host has left, or has been gone for two minutes. */
  private async replaceHost(): Promise<void> {
    const { mode, host, state, gone } = this.load();
    if (!isLive(mode) || state.phase === "ended") return;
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
    const { mode, state, vote, gone, host, seal, runOutAt, offer, rabbitUntil } = this.load();
    const times: number[] = [];
    if (isLive(mode) && state.phase !== "ended" && this.ctx.getWebSockets().length > 0) {
      const now = Date.now();
      times.push(now + (state.phase === "between" ? WAIT.silence * 1.5 : WAIT.silence / 2));
      if (vote) times.push(vote.endsAt);
      if (gone[host] !== undefined) times.push(Math.max(now + 1000, gone[host] + WAIT.host));
    } else if (vote) times.push(vote.endsAt);
    if (offer) times.push(offer.endsAt);
    if (rabbitUntil !== null) times.push(rabbitUntil);
    if (seal) times.push(seal.until);
    if (runOutAt !== null) times.push(runOutAt);
    const next = Math.min(...times);
    const planned = await this.ctx.storage.getAlarm();
    if (times.length > 0 && (planned === null || planned > next)) await this.ctx.storage.setAlarm(next);
  }

  private showEveryone(): void {
    const saved = this.load();
    for (const socket of this.ctx.getWebSockets()) send(socket, { type: "game", game: this.viewFor(saved, attachmentOf(socket).player) });
  }

  /**
   * The only way anything leaves this object towards a screen. It starts from nothing and adds what this
   * one viewer may see. The only hidden thing it ever adds is a player's own two cards.
   */
  private viewFor(s: Saved, viewer: string | null): TableView {
    const own = viewer !== null && s.cards ? this.secret().dealt?.holes[viewer] : undefined;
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
      voice: s.voice,
      offer: s.offer,
      clock: s.clock && {
        level: levelOf(s.clock) + 1,
        minutes: s.clock.minutes,
        nextAt: s.clock.since === null ? null : s.clock.since - s.clock.banked + (levelOf(s.clock) + 1) * s.clock.minutes * 60_000,
      },
      mayRabbit: s.rabbitUntil !== null,
      seal: s.seal && {
        handId: s.seal.handId,
        roots: s.seal.roots,
        order: s.seal.order,
        asked: s.seal.asked,
        stage: s.seal.stage,
        commits: s.seal.stage === "reveal" ? s.seal.commits : {},
      },
      cards: s.cards && { fair: s.cards.fair, board: s.cards.board, board2: s.cards.board2, rabbit: s.cards.rabbit, shown: s.cards.shown, mine: own ?? null },
      now: Date.now(),
    };
  }

  private chat(): ChatMessage[] {
    return this.ctx.storage.sql.exec<{ seq: number; at: number; by: string; text: string }>("SELECT seq, at, by, text FROM chat ORDER BY seq").toArray();
  }

  private slowDown(player: string, what: "chat" | "move" | "nudged" | "thrown" | "voice" | "talk", most: number): void {
    const key = `${what} ${player}`;
    const now = Date.now();
    const recent = (this.recent.get(key) ?? []).filter((at) => now - at < 10_000);
    must(recent.length < most, "too_fast");
    this.recent.set(key, [...recent, now]);
  }

  private load(): Saved {
    const saved = this.ctx.storage.kv.get<Saved>("game");
    if (!saved) throw new Error("this table has no game");
    // Games started before live tables existed lack the newer fields.
    const older = { mode: "real-cards-one-phone" as const, code: null, host: "", names: {}, turn: saved.version, turnSince: saved.startedAt, gone: {}, paused: false, vote: null, claims: {}, disagreed: false, seal: null, cards: null, runOutAt: null, hands: [], tallies: {}, offer: null, asksTwice: false, voice: false, clock: null, rabbitUntil: null };
    const state: GameState = { ...saved.state, extras: saved.state.extras ?? { straddles: false, straddler: null, bomb: 0, bounty: 0 }, tournament: saved.state.tournament ?? null };
    return { ...older, ...saved, state };
  }

  private save(saved: Saved, by: string, events: LogEvent[]): void {
    saved.version += 1;
    if (saved.state.phase === "ended") {
      Object.assign(saved, { seal: null, runOutAt: null, vote: null, offer: null, rabbitUntil: null });
      this.ctx.storage.kv.delete("secret");
    }
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.kv.put("game", saved);
      if (events.length > 0) this.ctx.storage.sql.exec("INSERT INTO log (at, by, events) VALUES (?, ?, ?)", Date.now(), by, JSON.stringify(events));
      if (saved.state.phase === "ended") this.ctx.storage.sql.exec("DELETE FROM chat"); // talk stays at the table
    });
    if (saved.voice) this.endVoice(saved);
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

const levelOf = ({ minutes, banked, since }: Clock) => Math.floor((banked + (since === null ? 0 : Date.now() - since)) / (minutes * 60_000));
const isLive = (mode: TableMode) => mode !== "real-cards-one-phone";
const attachmentOf = (socket: WebSocket) => socket.deserializeAttachment() as { player: string | null; at: number; voice?: { muted: boolean; since: number } | null };
const setVoice = (socket: WebSocket, voice: { muted: boolean; since: number } | null) => socket.serializeAttachment({ ...attachmentOf(socket), voice });

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function must(condition: unknown, problem: GameProblem): asserts condition {
  if (!condition) throw new Refusal(problem);
}
