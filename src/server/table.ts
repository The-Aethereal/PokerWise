import { DurableObject } from "cloudflare:workers";
import { createGame, type NewGame } from "../engine/engine";
import { record, undo, type Recorded } from "../engine/history";
import { RuleError } from "../engine/types";
import type { CommandBody, GameProblem, LogEntry, LogEvent, TableView } from "../shared/games";

interface Saved extends Recorded {
  version: number;
  startedAt: number;
  /** Ids of recent commands, so a resend is recognised. */
  seen: string[];
}

const REMEMBERED_IDS = 50;

export type CommandResult = { ok: true; view: TableView } | { ok: false; problem: GameProblem; view: TableView };

/**
 * One live game. Everything is saved to storage before an answer is sent, because memory can vanish
 * between messages. The caller checks who is asking; this class checks the rules.
 */
export class Table extends DurableObject<PokerWiseEnv> {
  constructor(ctx: DurableObjectState, env: PokerWiseEnv) {
    super(ctx, env);
    // Entries are only ever added. Undo adds an entry too.
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, by TEXT NOT NULL, events TEXT NOT NULL)");
  }

  start(game: NewGame, by: string): { ok: true } | { ok: false; problem: GameProblem } {
    if (this.load()) throw new Error("this table already has a game");
    try {
      const state = createGame(game);
      this.save({ state, past: [], version: 0, startedAt: Date.now(), seen: [] }, by, [{ type: "start", buyIn: game.buyIn, ...game.blinds }]);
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
    return viewOf(this.loaded());
  }

  command({ id, version, command }: CommandBody, by: string): CommandResult {
    const saved = this.loaded();
    if (saved.seen.includes(id)) return { ok: true, view: viewOf(saved) };
    if (version !== saved.version) return { ok: false, problem: "stale", view: viewOf(saved) };
    try {
      let next: Recorded;
      let events: LogEvent[];
      if (command.type === "undo") {
        const back = undo(saved);
        next = back.next;
        events = [{ type: "undo", undone: back.undone }];
      } else {
        ({ next, events } = record(saved, command));
      }
      const after: Saved = { ...saved, ...next, version: version + 1, seen: [...saved.seen, id].slice(-REMEMBERED_IDS) };
      this.save(after, by, events);
      return { ok: true, view: viewOf(after) };
    } catch (error) {
      if (error instanceof RuleError) return { ok: false, problem: error.problem, view: viewOf(saved) };
      throw error;
    }
  }

  note(event: LogEvent, by: string): void {
    this.save(this.loaded(), by, [event]);
  }

  log(): LogEntry[] {
    return this.ctx.storage.sql
      .exec<{ seq: number; at: number; by: string; events: string }>("SELECT seq, at, by, events FROM log ORDER BY seq DESC LIMIT 500")
      .toArray()
      .map((row) => ({ ...row, events: JSON.parse(row.events) as LogEvent[] }));
  }

  private load(): Saved | undefined {
    return this.ctx.storage.kv.get<Saved>("game");
  }

  private loaded(): Saved {
    const saved = this.load();
    if (!saved) throw new Error("this table has no game");
    return saved;
  }

  private save(saved: Saved, by: string, events: LogEvent[]): void {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.kv.put("game", saved);
      this.ctx.storage.sql.exec("INSERT INTO log (at, by, events) VALUES (?, ?, ?)", Date.now(), by, JSON.stringify(events));
    });
  }
}

function viewOf({ state, past, version, startedAt }: Saved): TableView {
  return { state, version, startedAt, undoSteps: past.length };
}
