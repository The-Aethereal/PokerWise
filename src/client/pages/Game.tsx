import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { Me } from "../../shared/api";
import { BackIcon, MenuIcon, UndoIcon } from "../art/icons";
import { Between } from "../game/Between";
import { Betting } from "../game/Betting";
import { Felt } from "../game/Felt";
import { Results } from "../game/Results";
import { BlindsSheet, EndSheet, LogSheet, PlayersSheet, RebuySheet } from "../game/Sheets";
import { Showdown } from "../game/Showdown";
import { useGame, useScreenAwake, type GameControl } from "../game/useGame";
import { useText } from "../i18n";
import { Sheet } from "../Sheet";
import { BRAND, Shell } from "../Shell";

type Open = "menu" | "players" | "blinds" | "log" | "end" | { rebuy: string } | null;
const MENU = ["players", "blinds", "log", "end"] as const;

export function Game({ id, me }: { id: string; me: Me }) {
  const t = useText();
  const { control, missing, failed, reload } = useGame(id);
  const running = control !== null && control.game.state.phase !== "ended";
  useScreenAwake(running && control.game.operatorId === me.id);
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
  return <Table control={control} mine={control.game.operatorId === me.id} />;
}

function Table({ control, mine }: { control: GameControl; mine: boolean }) {
  const t = useText();
  const [open, setOpen] = useState<Open>(null);
  const { game, busy, problem, retry } = control;
  const { state } = game;
  const close = () => setOpen(null);
  return (
    <div className="game">
      <header className="game-bar">
        <Link className="icon-button" href="/" aria-label={t("game.leaveScreen")}>
          <BackIcon />
        </Link>
        <h1>{state.handNumber === 0 ? t("game.firstHand") : t("game.hand", { number: state.handNumber })}</h1>
        {mine && (
          <button className="bar-button" type="button" aria-disabled={game.undoSteps === 0} onClick={() => game.undoSteps > 0 && control.send({ type: "undo" })}>
            <UndoIcon />
            {t("game.undo")}
          </button>
        )}
        <button className="icon-button" type="button" aria-label={t("game.menu")} onClick={() => setOpen(mine ? "menu" : "log")}>
          <MenuIcon />
        </button>
      </header>
      <Felt game={game} />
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
        {!mine ? (
          <Watching control={control} />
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
          {MENU.map((item) => (
            <button key={item} className="button quiet wide" type="button" onClick={() => setOpen(item)}>
              {t(`menu.${item}`)}
            </button>
          ))}
        </Sheet>
      )}
      {open === "players" && <PlayersSheet control={control} onClose={close} onRebuy={(rebuy) => setOpen({ rebuy })} />}
      {open === "blinds" && <BlindsSheet control={control} onClose={close} />}
      {open === "log" && <LogSheet control={control} onClose={close} />}
      {open === "end" && <EndSheet control={control} onClose={close} />}
      {open !== null && typeof open === "object" && <RebuySheet control={control} player={open.rebuy} onClose={close} />}
    </div>
  );
}

function Watching({ control }: { control: GameControl }) {
  const t = useText();
  const { operatorId, names } = control.game;
  return (
    <>
      <h2>{t("watch.title", { name: names[operatorId]!.realName })}</h2>
      <p>{t("watch.body")}</p>
      <button className="button quiet wide" type="button" onClick={control.takeOver}>
        {t("watch.take")}
      </button>
      <p className="help">{t("watch.takeHelp")}</p>
    </>
  );
}
