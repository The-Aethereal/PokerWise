/**
 * The ledger's tamper check. The same few lines run on the server and in every browser.
 *
 *   hash = SHA-256(previousHash + canonicalJSON(entry))
 *
 * Changing any old entry changes its hash, and so every hash after it.
 */
import type { Stored } from "./types";

export const FIRST_PREVIOUS_HASH = "0".repeat(64);
export const FINGERPRINT_LENGTH = 12;

/** JSON with sorted keys and no spaces, so the same entry always gives the same text. */
export function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const parts = Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, v]) => `${JSON.stringify(key)}:${canonicalJSON(v)}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function hashEntry(previousHash: string, entry: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(previousHash + canonicalJSON(entry)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const fingerprint = (hash: string) => hash.slice(0, FINGERPRINT_LENGTH);

/** The newest entry a browser has already checked. */
export interface Remembered {
  seq: number;
  hash: string;
}

export type CheckResult =
  | { ok: true; count: number }
  /** An entry does not match its hash, is out of order, or does not add up to zero. */
  | { ok: false; problem: "altered" | "unbalanced"; seq: number }
  /** The chain is consistent, but it is not the one this browser saw before. */
  | { ok: false; problem: "rewritten"; seq: number };

export async function checkLedger(rows: Stored[], remembered: Remembered | null): Promise<CheckResult> {
  let previous = FIRST_PREVIOUS_HASH;
  for (const [i, { entry, hash }] of rows.entries()) {
    try {
      if (entry.seq !== i + 1 || (await hashEntry(previous, entry)) !== hash) return { ok: false, problem: "altered", seq: i + 1 };
      if (total(entry) !== 0) return { ok: false, problem: "unbalanced", seq: i + 1 };
    } catch {
      return { ok: false, problem: "altered", seq: i + 1 }; // not even shaped like an entry
    }
    previous = hash;
  }
  if (remembered && rows[remembered.seq - 1]?.hash !== remembered.hash) return { ok: false, problem: "rewritten", seq: remembered.seq };
  return { ok: true, count: rows.length };
}

function total(entry: Stored["entry"]): number {
  if (entry.type === "result") return entry.players.reduce((sum, p) => sum + p.stack - p.boughtIn, 0);
  if (entry.type === "correction") return entry.changes.reduce((sum, c) => sum + c.change, 0);
  return 0;
}
