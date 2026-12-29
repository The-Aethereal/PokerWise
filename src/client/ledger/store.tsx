import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import type { Me } from "../../shared/api";
import type { LedgerAction, LedgerResponse } from "../../shared/ledger-api";
import { readBook, type Book, type Game } from "../../ledger/book";
import { checkLedger, type CheckResult, type Remembered } from "../../ledger/chain";
import type { Proposal } from "../../ledger/types";
import { loadLedger, sendLedger } from "../api";
import { problemText } from "../game/problems";
import type { TextKey } from "../i18n";

const MEMORY = "pokerwise.ledger";

function remembered(): Remembered | null {
  try {
    const value = JSON.parse(localStorage.getItem(MEMORY) ?? "null") as Remembered | null;
    return value && Number.isSafeInteger(value.seq) && typeof value.hash === "string" ? value : null;
  } catch {
    return null;
  }
}

function remember({ entries }: LedgerResponse): void {
  const last = entries.at(-1);
  if (!last) return;
  try {
    localStorage.setItem(MEMORY, JSON.stringify({ seq: last.entry.seq, hash: last.hash }));
  } catch {
    // Storage is blocked. The chain itself is still checked on every visit.
  }
}

export interface LedgerData extends LedgerResponse {
  book: Book;
}

/** What the last check in this browser found, and when it ran. */
export interface Checked {
  result: CheckResult;
  at: number;
}

interface Store {
  me: Me;
  /** Null until loaded, and also when an altered ledger cannot be trusted or read. */
  data: LedgerData | null;
  checked: Checked | null;
  failed: boolean;
  /** False when the ledger could not be fetched, so nothing was checked. */
  reload: () => Promise<boolean>;
  /** Returns what went wrong, or null. */
  act: (action: LedgerAction) => Promise<TextKey | null>;
}

const Context = createContext<Store | null>(null);

/** Loads the whole ledger, checks its chain, and warns if history changed since the last visit. */
export function LedgerProvider({ me, children }: { me: Me; children: ReactNode }) {
  const [data, setData] = useState<LedgerData | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [failed, setFailed] = useState(false);
  const newest = useRef(0); // an older answer that arrives late must not replace a newer one

  const take = useCallback(async (work: Promise<LedgerResponse>) => {
    const turn = ++newest.current;
    const response = await work;
    const result = await checkLedger(response.entries, remembered());
    if (turn !== newest.current) return;
    if (result.ok) remember(response);
    // The verdict first: nothing that goes wrong below may hide it.
    setChecked({ result, at: Date.now() });
    setFailed(false);
    setData(readable(response, result));
  }, []);

  const reload = useCallback(
    () =>
      take(loadLedger()).then(
        () => true,
        () => {
          setFailed(true);
          return false;
        },
      ),
    [take],
  );
  // Fetched again on each Play or Ledger page and on coming back to the app, since others add entries too.
  const [path] = useLocation();
  const page = path === "/" || path === "/new/record" || path.startsWith("/ledger") ? path : null;
  useEffect(() => void reload(), [reload, page]);
  useEffect(() => {
    const back = () => document.visibilityState === "visible" && void reload();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [reload]);

  const store = useMemo<Store>(
    () => ({
      me,
      data,
      checked,
      failed: failed && !checked,
      reload,
      act: async (action) => {
        try {
          await take(sendLedger(action));
          return null;
        } catch (error) {
          void reload();
          return problemText(error);
        }
      },
    }),
    [me, data, checked, failed, reload, take],
  );
  return <Context value={store}>{children}</Context>;
}

/** Figures from an altered ledger are not shown. A rebuilt one is consistent, so it is, under its warning. */
function readable(response: LedgerResponse, check: CheckResult): LedgerData | null {
  if (!check.ok && check.problem !== "rewritten") return null;
  try {
    return { ...response, book: readBook(response.entries.map((e) => e.entry)) };
  } catch {
    return null;
  }
}

export function useLedger(): Store {
  const store = useContext(Context);
  if (!store) throw new Error("used outside LedgerProvider");
  return store;
}

export interface Waiting {
  /** Corrections this player still has to answer. */
  approvals: { game: Game; proposal: Proposal }[];
  /** Games this player hosted that someone objects to. */
  objections: Game[];
}

export function useWaiting(): Waiting {
  const { me, data } = useLedger();
  return useMemo(() => {
    const games = data?.book.open?.games ?? [];
    return {
      approvals: (data?.proposals ?? []).flatMap((proposal) => {
        const game = games.find((g) => g.seq === proposal.result);
        const asked = proposal.changes.some((c) => c.id === me.id) && !proposal.approvals.includes(me.id);
        return game && asked ? [{ game, proposal }] : [];
      }),
      objections: games.filter((g) => g.result.host.id === me.id && g.objections.some((o) => o.open)),
    };
  }, [me, data]);
}
