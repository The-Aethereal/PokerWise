import { useCallback, useEffect, useRef, useState } from "react";
import { WAIT } from "../../shared/config";
import type { ChatMessage, CommandBody, GameView, LiveMessage, SealMessage, TableCommand, TableView, VoiceMember, VoiceMessage, VoiceSignal } from "../../shared/games";
import { ApiError, loadGame, sendCommand, takeOver } from "../api";
import type { TextKey } from "../i18n";
import type { Flying } from "./Extras";
import { problemText } from "./problems";

export interface GameControl {
  game: GameView;
  busy: boolean;
  problem: TextKey | null;
  /** Set when an action may not have arrived. Trying again is safe, because it carries the same id. */
  retry: (() => void) | null;
  send: (command: TableCommand) => Promise<boolean>;
  takeOver: () => void;
  chat: ChatMessage[];
  /** False while the live connection is down. */
  live: boolean;
  /** Who is waiting for this player, after a nudge. */
  nudged: { by: string; at: number } | null;
  /** What is in the air right now. */
  flying: Flying[];
  /** Add this to the phone's clock to get the table's. */
  clockOffset: number;
  /** Speaks over the live connection: the shuffle, and setting up voice chat. */
  say: (message: SealMessage | VoiceMessage) => void;
  voice: { members: VoiceMember[]; signals: (listen: (from: string, signal: VoiceSignal) => void) => () => void };
}

export function useGame(id: string): { control: GameControl | null; missing: boolean; failed: boolean; reload: () => void } {
  const [game, setGame] = useState<GameView | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TextKey | null>(null);
  const [waiting, setWaiting] = useState<CommandBody | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [nudged, setNudged] = useState<{ by: string; at: number } | null>(null);
  const [flying, setFlying] = useState<Flying[]>([]);
  const [clockOffset, setClockOffset] = useState(0);
  const working = useRef(false); // a second tap can come before React draws the busy state

  /** Answers and live updates can overtake each other. The newest version wins. */
  const take = useCallback(
    (view: TableView | GameView) => {
      setClockOffset(view.now - Date.now());
      setGame((old) => (old && view.version < old.version ? old : { ...view, id, names: { ...old?.names, ...view.names } }));
    },
    [id],
  );

  const reload = useCallback(async () => {
    setFailed(false);
    try {
      take(await loadGame(id));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setMissing(true);
      else setFailed(true);
    }
  }, [id, take]);
  useEffect(() => void reload(), [reload]);

  // Whatever they were waiting for has happened.
  const turn = game?.turn;
  useEffect(() => setNudged(null), [turn]);

  const socket = useRef<WebSocket | null>(null);
  const [members, setMembers] = useState<VoiceMember[]>([]);
  const listeners = useRef(new Set<(from: string, signal: VoiceSignal) => void>());
  const signals = useCallback((listen: (from: string, signal: VoiceSignal) => void) => {
    listeners.current.add(listen);
    return () => void listeners.current.delete(listen);
  }, []);
  const say = useCallback((message: SealMessage | VoiceMessage) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
  }, []);
  const live = useLive(game !== null && game.state.phase !== "ended" ? `/api/games/${id}/live` : null, (message) => {
    if (message.type === "game") take(message.game);
    else if (message.type === "voice") setMembers(message.members);
    else if (message.type === "voiceSignal") for (const listen of listeners.current) listen(message.from, message.signal);
    else if (message.type === "throw") {
      const key = Date.now() + Math.random();
      setFlying((old) => [...old.slice(-7), { ...message, key }]);
      setTimeout(() => setFlying((old) => old.filter((f) => f.key !== key)), 1800);
    } else if (message.type === "nudge") setNudged({ by: message.by, at: Date.now() });
    else setChat((old) => [...old, ...message.messages.filter((m) => !old.some((o) => o.seq === m.seq))].slice(-50));
  }, socket);

  async function run(work: () => Promise<GameView>, onLost: () => void): Promise<boolean> {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setProblem(null);
    setWaiting(null);
    try {
      take(await work());
      return true;
    } catch (error) {
      setProblem(problemText(error));
      if (error instanceof ApiError && error.game) take(error.game);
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
    send: (command: TableCommand) => post({ id: crypto.randomUUID(), turn: game.turn, command }),
    takeOver: () => void run(() => takeOver(id), () => {}),
    chat,
    live,
    nudged,
    flying,
    clockOffset,
    say,
    voice: { members, signals },
  };
  return { control, missing, failed: failed && !game, reload };
}

/** Keeps one live connection open, and opens a new one whenever it breaks. The table then sends everything again. */
export function useLive(path: string | null, onMessage: (message: LiveMessage) => void, current?: { current: WebSocket | null }): boolean {
  const [open, setOpen] = useState(true); // assume the best for the first moment
  const receive = useRef(onMessage);
  receive.current = onMessage;

  useEffect(() => {
    if (!path) return;
    let socket: WebSocket | null = null;
    let stopped = false;
    let tries = 0;
    let again: ReturnType<typeof setTimeout> | undefined;
    let heard = Date.now();

    const connect = () => {
      clearTimeout(again);
      if (stopped || (socket && socket.readyState <= WebSocket.OPEN)) return;
      const mine = new WebSocket(`${location.origin.replace(/^http/, "ws")}${path}`);
      socket = mine;
      if (current) current.current = mine;
      heard = Date.now();
      mine.onmessage = ({ data }) => {
        heard = Date.now();
        if (data === "pong") return;
        tries = 0;
        setOpen(true);
        receive.current(JSON.parse(data as string) as LiveMessage);
      };
      mine.onclose = () => {
        if (stopped || socket !== mine) return;
        socket = null;
        setOpen(false);
        again = setTimeout(connect, Math.min(8000, 400 * 2 ** tries++));
      };
    };
    const hello = setInterval(() => {
      // A dead connection can look open for minutes. No answer to the last hello means it is gone.
      if (socket?.readyState === WebSocket.OPEN && Date.now() - heard > WAIT.ping * 2) {
        const dead = socket;
        socket = null;
        dead.close();
        setOpen(false);
        connect();
      } else if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
    }, WAIT.ping);
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      tries = 0;
      if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
      connect();
    };
    connect();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      stopped = true;
      clearTimeout(again);
      clearInterval(hello);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      socket?.close();
    };
  }, [path]);
  return open;
}

/** The table's time, ticking once a second. */
export function useTableClock(control: GameControl): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now + control.clockOffset;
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
