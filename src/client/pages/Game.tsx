import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { Me } from "../../shared/api";
import { dealsCards } from "../../shared/config";
import { BackIcon, ChatIcon, HelpIcon, MenuIcon, UndoIcon } from "../art/icons";
import { Between } from "../game/Between";
import { Betting } from "../game/Betting";
import { ChatSheet, ChatToast } from "../game/Chat";
import { FairMark, FairSheet, PeekCards } from "../game/Dealt";
import { useFairPlay, type FairPlay } from "../game/fairPlay";
import { ClockLine, ExtrasSheet, ThrowSheet } from "../game/Extras";
import { useTableSounds } from "../game/feel";
import { Felt } from "../game/Felt";
import { OwnPanel, useNudge } from "../game/Own";
import { InviteSheet, OwnPlayersSheet } from "../game/OwnSheets";
import { Results } from "../game/Results";
import { BlindsSheet, EndSheet, LogSheet, PlayersSheet, RebuySheet } from "../game/Sheets";
import { Showdown } from "../game/Showdown";
import { useGame, useScreenAwake, type GameControl } from "../game/useGame";
import { useVoice, type Voice } from "../game/voice";
import { VoiceBar } from "../game/VoiceBar";
import { useText } from "../i18n";
import { HelpSheet } from "../learn/Help";
import { Sheet } from "../Sheet";
import { BRAND, Shell } from "../Shell";

type Item = "invite" | "extras" | "players" | "blinds" | "pause" | "log" | "chat" | "end";
type Open = "menu" | "fair" | "help" | Item | { rebuy: string } | { throwAt: string } | null;
const ONE_PHONE_MENU: Item[] = ["players", "extras", "blinds", "log", "end"];
const OWN_MENU: Item[] = ["invite", "players", "extras", "chat", "log"];
const HOST_MENU: Item[] = ["invite", "players", "extras", "chat", "blinds", "pause", "log", "end"];

export function Game({ id, me }: { id: string; me: Me }) {
  const t = useText();
  const { control, missing, failed, reload } = useGame(id);
  const running = control !== null && control.game.state.phase !== "ended";
  const own = control !== null && control.game.mode !== "real-cards-one-phone";
  const play = useFairPlay(control, me.id);
  const seated = control !== null && control.game.state.seats.some((s) => s.id === me.id && !s.left);
  const voice = useVoice(control, me.id, running && seated && control.game.voice);
  useScreenAwake(running && (own || control.game.operatorId === me.id));
  useNudge(control);
  useTableSounds(control?.game ?? null, me.id);
  useEffect(() => {
    document.title = `${t("game.table")} · ${BRAND}`;
  }, [t]);

  if (missing || failed) {
    return (
      <Shell>
        <h1>{t(missing ? "game.missingTitle" : "error.loadTitle")}</h1>
        <p>{t(missing ? "game.missingBody" : "error.loadBody")}</p>
        {missing ? (
          <Link className="button" href="/">
            {t("error.goHome")}
          </Link>
        ) : (
          <button className="button" type="button" onClick={reload}>
            {t("error.retry")}
          </button>
        )}
      </Shell>
    );
  }
  if (!control) return <p className="centred" role="status">{t("loading")}</p>;
  if (!running) {
    return (
      <Shell>
        <Results game={control.game} />
      </Shell>
    );
  }
  return <Table control={control} me={me.id} own={own} play={play} voice={voice} />;
}

function Table({ control, me, own, play, voice }: { control: GameControl; me: string; own: boolean; play: FairPlay; voice: Voice }) {
  const t = useText();
  const [open, setOpen] = useState<Open>(null);
  const { game, busy, problem, retry, chat } = control;
  const { state } = game;
  const mine = game.operatorId === me;
  const [read, setRead] = useState(0);
  const lastChat = chat.at(-1);
  const unread = lastChat !== undefined && lastChat.seq > read && lastChat.by !== me;
  const seated = state.seats.some((s) => s.id === me && !s.left);
  const lobby = own && state.handNumber === 0 && !game.seal;
  /** With a table screen, a player's phone shows just their own cards. */
  const peeking = game.mode === "table-screen" && seated && !lobby;
  const close = () => {
    if (open === "chat") setRead(lastChat?.seq ?? 0);
    setOpen(null);
  };
  const choose = (item: Item) => {
    if (item === "pause") void control.send({ type: "pause", on: !game.paused }).then(close);
    else setOpen(item);
  };
  return (
    <div className={lobby ? "game lobby" : peeking ? "game peeking" : "game"}>
      <header className="game-bar">
        <Link className="icon-button" href="/" aria-label={t("game.leaveScreen")}>
          <BackIcon />
        </Link>
        <h1>{state.handNumber === 0 ? t("game.firstHand") : t("game.hand", { number: state.handNumber })}</h1>
        {game.cards && <FairMark play={play} onOpen={() => setOpen("fair")} />}
        {mine && !dealsCards(game.mode) && (
          <button className="bar-button" type="button" aria-disabled={game.undoSteps === 0} onClick={() => game.undoSteps > 0 && control.send({ type: "undo" })}>
            <UndoIcon />
            <span className={own ? "roomy" : undefined}>{t("game.undo")}</span>
          </button>
        )}
        {own && (
          <button className="icon-button" type="button" aria-label={t(unread ? "chat.unread" : "chat.title")} onClick={() => setOpen("chat")}>
            <ChatIcon />
            {unread && open !== "chat" && <span className="unread" />}
          </button>
        )}
        <button className="icon-button" type="button" aria-label={t("help.title")} onClick={() => setOpen("help")}>
          <HelpIcon />
        </button>
        <button className="icon-button" type="button" aria-label={t("game.menu")} onClick={() => setOpen(mine || own ? "menu" : "log")}>
          <MenuIcon />
        </button>
      </header>
      {peeking ? <PeekCards game={game} mine={play.mine} me={me} /> : <Felt game={game} flying={control.flying} {...(own ? { me } : {})} {...(own && seated ? { onSeat: (throwAt: string) => setOpen({ throwAt }) } : {})} />}
      {own && !control.live ? (
        <p className="toast" role="status">
          {t("game.reconnecting")}
        </p>
      ) : (
        own && open !== "chat" && <ChatToast chat={chat} me={me} names={game.names} />
      )}
      <main className="panel" aria-busy={busy}>
        {problem && open === null && (
          <div className="panel-problem" role="alert">
            <span>{t(problem)}</span>
            {retry && (
              <button className="button" type="button" onClick={retry}>
                {t("error.retry")}
              </button>
            )}
          </div>
        )}
        {control.nudged && (
          <p className="panel-notice" role="alert">
            {t("wait.nudged", { name: game.names[control.nudged.by]?.realName ?? "" })}
          </p>
        )}
        {!own && <ClockLine control={control} />}
        {game.voice && seated && <VoiceBar voice={voice} members={control.voice.members} game={game} />}
        {own ? (
          <OwnPanel control={control} me={me} play={play} onRebuy={() => setOpen({ rebuy: me })} />
        ) : !mine ? (
          <Watching control={control} me={me} />
        ) : state.phase === "betting" ? (
          <Betting control={control} />
        ) : state.phase === "showdown" ? (
          <Showdown control={control} />
        ) : (
          <Between control={control} onRebuy={(rebuy) => setOpen({ rebuy })} onPlayers={() => setOpen("players")} />
        )}
      </main>

      {open === "menu" && (
        <Sheet title={t("game.menu")} onClose={close}>
          {(!own ? ONE_PHONE_MENU : mine ? HOST_MENU : OWN_MENU).filter((item) => item !== "blinds" || !state.tournament).map((item) => (
            <button key={item} className="button quiet wide" type="button" onClick={() => choose(item)}>
              {t(item === "pause" && game.paused ? "pause.resume" : `menu.${item}`)}
            </button>
          ))}
        </Sheet>
      )}
      {open === "help" && <HelpSheet onClose={close} />}
      {open === "fair" && <FairSheet game={game} play={play} me={me} onClose={close} />}
      {open === "invite" && game.code && <InviteSheet code={game.code} onClose={close} />}
      {open === "chat" && <ChatSheet control={control} me={me} onClose={close} />}
      {open === "players" && own && <OwnPlayersSheet control={control} me={me} onClose={close} onRebuy={() => setOpen({ rebuy: me })} />}
      {open === "players" && !own && <PlayersSheet control={control} onClose={close} onRebuy={(rebuy) => setOpen({ rebuy })} />}
      {open === "blinds" && <BlindsSheet control={control} onClose={close} />}
      {open === "log" && <LogSheet control={control} onClose={close} />}
      {open === "end" && <EndSheet control={control} onClose={close} />}
      {open === "extras" && <ExtrasSheet control={control} onClose={close} />}
      {open !== null && typeof open === "object" && "throwAt" in open && <ThrowSheet control={control} at={open.throwAt} onClose={close} />}
      {open !== null && typeof open === "object" && "rebuy" in open && <RebuySheet control={control} player={open.rebuy} onClose={close} />}
    </div>
  );
}

function Watching({ control, me }: { control: GameControl; me: string }) {
  const t = useText();
  const { operatorId, names, state } = control.game;
  return (
    <>
      <h2>{t("watch.title", { name: names[operatorId]!.realName })}</h2>
      <p>{t("watch.body")}</p>
      {state.seats.some((s) => s.id === me && !s.left) && (
        <>
          <button className="button quiet wide" type="button" onClick={control.takeOver}>
            {t("watch.take")}
          </button>
          <p className="help">{t("watch.takeHelp")}</p>
        </>
      )}
    </>
  );
}
