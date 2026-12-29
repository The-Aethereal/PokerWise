import { DurableObject } from "cloudflare:workers";
import { changesBetween, readBook, type Book, type Game } from "../ledger/book";
import { canonicalJSON, FIRST_PREVIOUS_HASH, hashEntry } from "../ledger/chain";
import type { Entry, EntryBody, Lapsed, Person, Proposal, Row, Stored } from "../ledger/types";
import { LEDGER_DAILY_LIMIT, PLACE_MAX, PROPOSAL_DAYS, REASON_MAX, SEMESTER_NAME_MAX } from "../shared/config";
import type { LedgerAction, LedgerProblem, LedgerResponse, RowInput } from "../shared/ledger-api";
import type { PlayerName, TableMode } from "../shared/games";
import { cleanText } from "../shared/nickname";

export type LedgerResult = { ok: true } | { ok: false; problem: LedgerProblem };

export interface FinishedGame {
  game: string;
  mode: TableMode;
  startedAt: number;
  place: string | null;
  hands: number;
  tournament?: true;
  host: string;
  players: RowInput[];
}

class Refusal extends Error {
  constructor(readonly problem: LedgerProblem) {
    super(problem);
  }
}

const STILL_WAITING = "status = 'pending' AND expires_at > ?";

/**
 * The only writer of the ledger. There is one of these for the whole club, and it handles one request
 * at a time, so the chain cannot split. Entries live in D1; every decision here is made from them.
 *
 * It offers no way to change a balance other than a result that adds up to zero or a correction
 * approved by everyone it affects.
 */
export class Ledger extends DurableObject<PokerWiseEnv> {
  #last: Promise<unknown> = Promise.resolve();

  act(userId: string, action: LedgerAction): Promise<LedgerResult> {
    return this.inTurn(async () => {
      const entries = (await readEntries(this.env.DB)).map((s) => s.entry);
      const book = readBook(entries);
      const by = await this.person(userId);
      await this.limit(entries, by, action);
      switch (action.type) {
        case "startSemester":
          return this.startSemester(book, by, action.name);
        case "closeSemester":
          return this.closeSemester(book, by, action.name);
        case "appointBackup": {
          // Only the first admin chooses the backup, so a backup cannot hand the role on.
          check(by.id === this.env.ADMIN_ID, "not_admin");
          const person = action.player ? await this.person(action.player) : null;
          check(person?.id !== by.id && person?.id !== book.backupAdmin?.id, "no_change");
          return this.append(by, { type: "backup_admin", person });
        }
        case "record": {
          check(action.players.some((p) => p.id === by.id), "not_in_game");
          const semester = book.open;
          check(semester, "no_semester");
          const players = await this.rows(action.players);
          check(players.every((p) => p.boughtIn > 0), "not_zero");
          const place = clean(action.place, PLACE_MAX) || null;
          const earlier = book.semesters.flatMap((s) => s.games).find((g) => g.result.game === action.game)?.result;
          if (earlier) {
            // The same thing sent twice is fine. New figures under a used id must not vanish without a word.
            check(earlier.host.id === by.id && canonicalJSON(earlier.players) === canonicalJSON(players), "already_recorded");
            return { ok: true };
          }
          // A live table's id belongs to that table, or someone at it could get in ahead of the real result.
          check(!(await this.env.DB.prepare("SELECT 1 FROM games WHERE id = ?").bind(action.game).first()), "already_recorded");
          return this.append(by, { type: "result", semester: semester.seq, game: action.game, mode: "ledger-only", startedAt: Date.now(), place, hands: null, host: by, players }, { ref: action.game });
        }
        case "object": {
          const game = openGame(book, action.result);
          check(isIn(game, by), "not_in_game");
          check(!game.objections.some((o) => o.open && o.by.id === by.id), "already_objected");
          const reason = clean(action.reason, REASON_MAX);
          check(reason, "bad_text");
          return this.append(by, { type: "objection", result: game.seq, reason });
        }
        case "withdrawObjection": {
          const game = book.open?.games.find((g) => g.objections.some((o) => o.seq === action.objection && o.open && o.by.id === by.id));
          check(game, "not_found");
          return this.append(by, { type: "objection_withdrawn", objection: action.objection });
        }
        case "propose":
          return this.propose(book, by, action);
        case "answer":
          return this.answer(book, by, action.proposal, action.answer);
      }
    });
  }

  /** Adds a finished table. Asking again for the same one changes nothing. Until this says ok, the game is not finished. */
  recordGame({ host, players, ...rest }: FinishedGame): Promise<LedgerResult> {
    return this.inTurn(async () => {
      const { open, semesters } = readBook((await readEntries(this.env.DB)).map((s) => s.entry));
      if (semesters.some((s) => s.games.some((g) => g.result.game === rest.game))) return { ok: true };
      check(open, "no_semester");
      const by = await this.person(host);
      return this.append(by, { type: "result", semester: open.seq, host: by, players: await this.rows(players), ...rest }, { ref: rest.game });
    });
  }

  private async startSemester(book: Book, by: Person, typed: string): Promise<LedgerResult> {
    this.mustBeAdmin(book, by);
    check(!book.open, "semester_open");
    const name = clean(typed, SEMESTER_NAME_MAX);
    check(name, "bad_text");
    check(!book.semesters.some((s) => s.name.toLowerCase() === name.toLowerCase()), "name_taken");
    return this.append(by, { type: "semester_started", name });
  }

  private async closeSemester(book: Book, by: Person, typed: string): Promise<LedgerResult> {
    this.mustBeAdmin(book, by);
    check(book.open, "no_semester");
    check(clean(typed, SEMESTER_NAME_MAX) === book.open.name, "wrong_name");
    // Checked by the database in the same step as the write, so a game cannot start in between.
    const quiet = `NOT EXISTS (SELECT 1 FROM games WHERE ended_at IS NULL) AND NOT EXISTS (SELECT 1 FROM proposals WHERE status = 'pending' AND expires_at > ${Date.now()})`;
    return this.append(by, { type: "semester_closed", semester: book.open.seq, name: book.open.name }, { onlyIf: quiet });
  }

  private async propose(book: Book, by: Person, action: Extract<LedgerAction, { type: "propose" }>): Promise<LedgerResult> {
    const db = this.env.DB;
    const game = openGame(book, action.result);
    check(isIn(game, by), "not_in_game");
    const reason = clean(action.reason, REASON_MAX);
    check(reason, "bad_text");
    if (await db.prepare("SELECT 1 FROM proposals WHERE id = ?").bind(action.id).first()) return { ok: true }; // a resend
    check(!(await db.prepare(`SELECT 1 FROM proposals WHERE result = ? AND ${STILL_WAITING}`).bind(game.seq, Date.now()).first()), "correction_waiting");
    const all = await this.rows(action.players);
    const players = all.filter((p) => p.boughtIn > 0 || p.stack > 0 || game.players.some((r) => r.id === p.id));
    check(game.players.every((p) => players.some((r) => r.id === p.id)), "unknown_player"); // nobody vanishes; use zeros instead
    const changes = changesBetween(game.players, players);
    check(changes.length > 0, "no_change");
    const at = Date.now();
    const proposal: Proposal = { id: action.id, result: game.seq, by, at, expiresAt: at + PROPOSAL_DAYS * 24 * 60 * 60 * 1000, reason, players, changes, approvals: [] };
    await db.prepare("INSERT INTO proposals (id, result, expires_at, body) VALUES (?, ?, ?, ?)").bind(proposal.id, proposal.result, proposal.expiresAt, JSON.stringify(proposal)).run();
    // Proposing a change to your own figures is agreeing to it.
    return changes.some((c) => c.id === by.id) ? this.answer(book, by, proposal.id, "approve") : { ok: true };
  }

  private async answer(book: Book, by: Person, id: string, answer: "approve" | "decline" | "withdraw"): Promise<LedgerResult> {
    const db = this.env.DB;
    const row = await db.prepare(`SELECT body FROM proposals WHERE id = ? AND ${STILL_WAITING}`).bind(id, Date.now()).first<{ body: string }>();
    check(row, "not_found");
    const proposal = JSON.parse(row.body) as Proposal;
    openGame(book, proposal.result);
    const affected = proposal.changes.some((c) => c.id === by.id);
    const update = (status: string, body: Proposal) => db.prepare("UPDATE proposals SET status = ?, body = ? WHERE id = ?").bind(status, JSON.stringify(body), id);

    if (answer === "withdraw") {
      check(proposal.by.id === by.id, "not_affected");
      await update("withdrawn", proposal).run();
      return { ok: true };
    }
    check(affected, "not_affected");
    if (answer === "decline") {
      await update("declined", { ...proposal, declinedBy: by }).run();
      return { ok: true };
    }
    if (!proposal.approvals.includes(by.id)) proposal.approvals.push(by.id);
    if (!proposal.changes.every((c) => proposal.approvals.includes(c.id))) {
      await update("pending", proposal).run();
      return { ok: true };
    }
    const { result, reason, players, changes } = proposal;
    const approvedBy = changes.map(({ id, name }) => ({ id, name }));
    return this.append(proposal.by, { type: "correction", result, proposal: id, reason, approvedBy, players, changes }, { ref: id, also: [update("approved", proposal)] });
  }

  /** The one place where an entry is written. */
  private async append(by: Person, body: EntryBody, { ref = null, onlyIf = "1", also = [] }: { ref?: string | null; onlyIf?: string; also?: D1PreparedStatement[] } = {}): Promise<LedgerResult> {
    const db = this.env.DB;
    if (ref && (await db.prepare("SELECT 1 FROM ledger_entries WHERE type = ? AND ref = ?").bind(body.type, ref).first())) return { ok: true };
    const last = await db.prepare("SELECT seq, hash FROM ledger_entries ORDER BY seq DESC LIMIT 1").first<{ seq: number; hash: string }>();
    const entry: Entry = { seq: (last?.seq ?? 0) + 1, at: Date.now(), by, ...body };
    const hash = await hashEntry(last?.hash ?? FIRST_PREVIOUS_HASH, entry);
    // The entry number is unique, so even a second writer could not split the chain.
    const insert = db.prepare(`INSERT INTO ledger_entries (seq, type, ref, body, hash) SELECT ?, ?, ?, ?, ? WHERE ${onlyIf}`).bind(entry.seq, entry.type, ref, canonicalJSON(entry), hash);
    const [written] = await db.batch([insert, ...also]);
    check(written!.meta.changes > 0, "still_busy");
    return { ok: true };
  }

  private async limit(entries: Entry[], by: Person, action: LedgerAction): Promise<void> {
    if (action.type === "answer") return; // answers are limited by the questions
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const written = entries.filter((e) => e.by.id === by.id && e.at > since).length;
    const asked = await this.env.DB.prepare("SELECT count(*) AS n FROM proposals WHERE json_extract(body, '$.by.id') = ? AND json_extract(body, '$.at') > ?").bind(by.id, since).first<{ n: number }>();
    check(written + asked!.n < LEDGER_DAILY_LIMIT, "too_many");
  }

  private mustBeAdmin(book: Book, by: Person): void {
    check(by.id === this.env.ADMIN_ID || by.id === book.backupAdmin?.id, "not_admin");
  }

  private async person(id: string): Promise<Person> {
    const row = await this.env.DB.prepare("SELECT real_name FROM users WHERE id = ?").bind(id).first<{ real_name: string }>();
    check(row, "unknown_player");
    return { id, name: row.real_name };
  }

  /** Adds real names, and insists that the chips add up. */
  private async rows(input: RowInput[]): Promise<Row[]> {
    check(new Set(input.map((p) => p.id)).size === input.length, "unknown_player");
    const { results } = await this.env.DB.prepare(`SELECT id, real_name FROM users WHERE id IN (${input.map(() => "?").join()})`)
      .bind(...input.map((p) => p.id))
      .all<{ id: string; real_name: string }>();
    const names = new Map(results.map((r) => [r.id, r.real_name]));
    check(names.size === input.length, "unknown_player");
    check(input.reduce((sum, p) => sum + p.stack - p.boughtIn, 0) === 0, "not_zero");
    return input.map(({ id, boughtIn, stack }) => ({ id, name: names.get(id)!, boughtIn, stack }));
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T | { ok: false; problem: LedgerProblem }> {
    const run = async () => {
      try {
        return await work();
      } catch (error) {
        if (error instanceof Refusal) return { ok: false as const, problem: error.problem };
        throw error;
      }
    };
    const next = this.#last.then(run, run);
    this.#last = next.catch(() => {});
    return next;
  }
}

export const theLedger = (env: PokerWiseEnv) => env.LEDGER.get(env.LEDGER.idFromName("club"));

/** Everything a signed-in player may read, which is the whole ledger. */
export async function readLedger(db: D1Database, admin: boolean): Promise<LedgerResponse> {
  const now = Date.now();
  const [entries, proposals, lapsed, users, live] = await Promise.all([
    readEntries(db),
    db.prepare(`SELECT body FROM proposals WHERE ${STILL_WAITING}`).bind(now).all<{ body: string }>(),
    db.prepare("SELECT status, body FROM proposals WHERE status IN ('declined', 'withdrawn') OR (status = 'pending' AND expires_at <= ?) ORDER BY expires_at DESC LIMIT 50").bind(now).all<{ status: string; body: string }>(),
    db.prepare("SELECT id, real_name, nickname, avatar FROM users").all<{ id: string; real_name: string; nickname: string | null; avatar: number }>(),
    db.prepare("SELECT g.created_at, u.id, u.real_name FROM games g JOIN users u ON u.id = g.operator_id WHERE g.ended_at IS NULL").all<{ created_at: number; id: string; real_name: string }>(),
  ]);
  return {
    entries,
    proposals: proposals.results.map((r) => JSON.parse(r.body) as Proposal),
    lapsed: lapsed.results.map((r) => ({ ...(JSON.parse(r.body) as Proposal), outcome: r.status === "pending" ? "expired" : (r.status as "declined" | "withdrawn") }) satisfies Lapsed),
    names: Object.fromEntries(users.results.map((u): [string, PlayerName] => [u.id, { realName: u.real_name, nickname: u.nickname, avatar: u.avatar }])),
    live: (admin ? live.results : []).map((g) => ({ startedAt: g.created_at, host: { id: g.id, name: g.real_name } })),
  };
}

async function readEntries(db: D1Database): Promise<Stored[]> {
  const { results } = await db.prepare("SELECT body, hash FROM ledger_entries ORDER BY seq").all<{ body: string; hash: string }>();
  return results.map((r) => ({ entry: JSON.parse(r.body) as Entry, hash: r.hash }));
}

function openGame(book: Book, result: number): Game {
  const game = book.semesters.flatMap((s) => s.games).find((g) => g.seq === result);
  check(game, "not_found");
  check(book.open?.games.includes(game), "semester_closed");
  return game;
}

const isIn = (game: Game, who: Person) => [...game.players, ...game.result.players].some((p) => p.id === who.id);

function clean(input: string, max: number): string {
  const result = cleanText(input, max);
  check(result.ok, "bad_text");
  return result.value;
}

function check(condition: unknown, problem: LedgerProblem): asserts condition {
  if (!condition) throw new Refusal(problem);
}

