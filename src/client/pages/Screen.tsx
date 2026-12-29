import { useEffect, useState } from "react";
import { Link } from "wouter";
import { nextDealer } from "../../engine/engine";
import type { GameView } from "../../shared/games";
import { linkScreen, loadScreen } from "../api";
import { WonList } from "../game/Between";
import { Felt } from "../game/Felt";
import { Invite, Qr } from "../game/Invite";
import type { Flying } from "../game/Extras";
import { useLive, useScreenAwake } from "../game/useGame";
import { useText, type TextKey } from "../i18n";
import { BRAND, Wordmark } from "../Shell";

const KEY = "pokerwise.screen";

/** 128 random bits. Whoever has them sees only what everyone at the table sees. */
function makeToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function savedToken(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function saveToken(token: string): void {
  try {
    sessionStorage.setItem(KEY, token);
  } catch {
    // The screen has to be linked again after a refresh.
  }
}

/** A laptop or TV as the table. It needs no sign-in and never receives a hidden card. */
export function Screen() {
  const t = useText();
  const [token, setToken] = useState(() => savedToken() ?? makeToken());
  const [game, setGame] = useState<GameView | null>(null);
  const [waiting, setWaiting] = useState(true);
  const [flying, setFlying] = useState<Flying[]>([]);
  const linked = game !== null;
  const over = game?.state.phase === "ended";

  useEffect(() => {
    document.title = `${t("screen.title")} · ${BRAND}`;
    saveToken(token);
  }, [token, t]);

  // Until a phone links it, ask now and then. After ten minutes, wait for a tap instead.
  useEffect(() => {
    if (linked || !waiting) return;
    const started = Date.now();
    let current = true;
    const ask = async () => {
      const found = await loadScreen(token).catch(() => null);
      if (current && found) setGame(found);
      else if (current && Date.now() - started > 10 * 60_000) setWaiting(false);
    };
    void ask();
    const timer = setInterval(ask, 2500);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [token, linked, waiting]);

  const live = useLive(linked && !over ? `/api/screens/${token}/live` : null, (message) => {
    if (message.type === "throw") {
      const key = Date.now() + Math.random();
      setFlying((old) => [...old.slice(-7), { ...message, key }]);
      setTimeout(() => setFlying((old) => old.filter((f) => f.key !== key)), 1800);
    }
    if (message.type === "game") setGame((old) => (old && message.game.version < old.version ? old : { ...message.game, id: old?.id ?? "", names: { ...old?.names, ...message.game.names } }));
  });
  useScreenAwake(linked && !over);

  const startAgain = () => {
    setGame(null);
    setWaiting(true);
    setToken(makeToken());
  };

  if (!game) {
    return (
      <main className="screen-link">
        <Wordmark />
        <h1>{t("screen.link")}</h1>
        <div className="screen-qr">
          <Qr text={`${location.origin}/link/${token}`} label={t("screen.qr")} />
        </div>
        <ol>
          <li>{t("screen.step1")}</li>
          <li>{t("screen.step2")}</li>
          <li>{t("screen.step3")}</li>
        </ol>
        {!waiting && (
          <button className="button" type="button" onClick={() => setWaiting(true)}>
            {t("screen.stillHere")}
          </button>
        )}
        <Link className="text-link" href="/">
          {t("privacy.back")}
        </Link>
      </main>
    );
  }
  return (
    <main className="screen">
      <Felt game={game} flying={flying} />
      <ScreenLine game={game} live={live} />
      {over && (
        <button className="button" type="button" onClick={startAgain}>
          {t("screen.again")}
        </button>
      )}
    </main>
  );
}

function ScreenLine({ game, live }: { game: GameView; live: boolean }) {
  const t = useText();
  const { state, names, code, seal, paused, operatorId } = game;
  const lobby = state.handNumber === 0 && state.phase === "between" && !seal;
  const say = (key: TextKey, values = {}) => <p>{t(key, values)}</p>;
  return (
    <div className="screen-line" role="status">
      {!live && state.phase !== "ended" && say("game.reconnecting")}
      {lobby && code ? (
        <Invite code={code} big />
      ) : paused ? (
        say("pause.on", { name: names[operatorId]!.realName })
      ) : seal ? (
        say("seal.shuffling")
      ) : state.phase === "ended" ? (
        say("results.title")
      ) : state.phase === "betting" ? (
        <p>
          <strong>{names[state.hand!.toAct!]!.realName}</strong> {t("game.toAct")}
        </p>
      ) : state.phase === "showdown" ? (
        say(game.cards ? "dealt.runOut" : "claim.toAnswer")
      ) : (
        <>
          <WonList game={game} />
          {nextDealer(state) && say("between.next", { name: names[nextDealer(state)!]!.realName })}
        </>
      )}
    </div>
  );
}

/** Opened by scanning a screen's code with a phone at the table. */
export function LinkScreen({ token }: { token: string }) {
  const t = useText();
  const [state, setState] = useState<{ game: string } | "asking" | "failed">("asking");
  useEffect(() => {
    let current = true;
    linkScreen(token).then(
      (game) => current && setState({ game }),
      () => current && setState("failed"),
    );
    return () => {
      current = false;
    };
  }, [token]);
  return (
    <>
      <h1>{t("screen.title")}</h1>
      {state === "asking" && <p role="status">{t("loading")}</p>}
      {state === "failed" && <p className="status problem">{t("screen.noTable")}</p>}
      {typeof state === "object" && (
        <>
          <p>{t("screen.linked")}</p>
          <Link className="button" href={`/game/${state.game}`}>
            {t("play.open")}
          </Link>
        </>
      )}
    </>
  );
}

