import { useCallback, useEffect, useRef, useState } from "react";
import type { CommandBody, GameView, TableCommand } from "../../shared/games";
import { ApiError, loadGame, sendCommand, takeOver } from "../api";
import type { TextKey } from "../i18n";
import { problemText } from "./problems";

export interface GameControl {
  game: GameView;
  busy: boolean;
  problem: TextKey | null;
  /** Set when an action may not have arrived. Trying again is safe, because it carries the same id. */
  retry: (() => void) | null;
  send: (command: TableCommand) => Promise<boolean>;
  takeOver: () => void;
}

export function useGame(id: string): { control: GameControl | null; missing: boolean; failed: boolean; reload: () => void } {
  const [game, setGame] = useState<GameView | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TextKey | null>(null);
  const [waiting, setWaiting] = useState<CommandBody | null>(null);
  const working = useRef(false); // a second tap can come before React draws the busy state

  const reload = useCallback(async () => {
    setFailed(false);
    try {
      const fresh = await loadGame(id);
      if (!working.current) setGame(fresh);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setMissing(true);
      else setFailed(true);
    }
  }, [id]);

  useEffect(() => {
    void reload();
    const back = () => document.visibilityState === "visible" && void reload();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [reload]);

  async function run(work: () => Promise<GameView>, onLost: () => void): Promise<boolean> {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setProblem(null);
    setWaiting(null);
    try {
      setGame(await work());
      return true;
    } catch (error) {
      setProblem(problemText(error));
      if (error instanceof ApiError && error.game) setGame(error.game);
      else if (!(error instanceof ApiError) || error.status >= 500) onLost();
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const post = (body: CommandBody) => run(() => sendCommand(id, body), () => setWaiting(body));

  const control = game && {
    game,
    busy,
    problem,
    retry: waiting && (() => void post(waiting)),
    send: (command: TableCommand) => post({ id: crypto.randomUUID(), version: game.version, command }),
    takeOver: () => void run(() => takeOver(id), () => {}),
  };
  return { control, missing, failed: failed && !game, reload };
}

/** Keeps the phone from locking during a game, where the browser allows it. */
export function useScreenAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let left = false;
    const hold = async () => {
      if (document.visibilityState !== "visible") return;
      const got = await navigator.wakeLock.request("screen").catch(() => undefined);
      if (left) void got?.release();
      else lock = got;
    };
    void hold();
    document.addEventListener("visibilitychange", hold); // the browser drops the lock when the page is hidden
    return () => {
      left = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [on]);
}
