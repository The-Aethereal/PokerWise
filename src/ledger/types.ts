/** Every ledger entry. Entries are only ever added. All amounts are whole chips. */
export interface Person {
  id: string;
  /** The real name at the time of the entry, so a later rename cannot change who an entry is about. */
  name: string;
}

export interface Row extends Person {
  boughtIn: number;
  stack: number;
}

export interface Change extends Person {
  change: number;
}

export type EntryBody =
  | { type: "semester_started"; name: string }
  | { type: "semester_closed"; semester: number; name: string }
  | { type: "backup_admin"; person: Person | null }
  | {
      type: "result";
      /** Entry number that started the semester. */
      semester: number;
      game: string;
      mode: "real-cards-one-phone" | "real-cards-own-phones" | "online" | "table-screen" | "ledger-only";
      startedAt: number;
      place: string | null;
      hands: number | null;
      /** Final stacks are prizes. Left out for ordinary games. */
      tournament?: true;
      host: Person;
      players: Row[];
    }
  | { type: "objection"; result: number; reason: string }
  | { type: "objection_withdrawn"; objection: number }
  | {
      type: "correction";
      result: number;
      proposal: string;
      reason: string;
      approvedBy: Person[];
      /** The corrected figures for the whole game. */
      players: Row[];
      /** What this entry adds to each balance. Zero for someone whose figures changed but not their balance. */
      changes: Change[];
    };

export type Entry = { seq: number; at: number; by: Person } & EntryBody;
export type EntryOf<T extends EntryBody["type"]> = Extract<Entry, { type: T }>;

export interface Stored {
  entry: Entry;
  hash: string;
}

/** A correction waiting for the people it affects. */
export interface Proposal {
  id: string;
  result: number;
  by: Person;
  at: number;
  expiresAt: number;
  reason: string;
  players: Row[];
  changes: Change[];
  approvals: string[];
  declinedBy?: Person;
}

/** A correction that came to nothing. */
export interface Lapsed extends Proposal {
  outcome: "declined" | "withdrawn" | "expired";
}
