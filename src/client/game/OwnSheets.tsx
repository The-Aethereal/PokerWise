import { useState } from "react";
import { Names } from "../art/Names";
import { useText } from "../i18n";
import { Sheet } from "../Sheet";
import { Invite } from "./Invite";
import type { GameControl } from "./useGame";

/** Players at a live table. Removing someone, or leaving, is for the table to decide. */
export function OwnPlayersSheet({ control, me, onClose, onRebuy }: { control: GameControl; me: string; onClose: () => void; onRebuy: () => void }) {
  const t = useText();
  const { state, names, gone, vote, operatorId } = control.game;
  const [sure, setSure] = useState<string | null>(null);
  const seated = state.seats.some((s) => s.id === me && !s.left);
  const ask = async (kind: "kick" | "leave", player: string) => (await control.send({ type: "startVote", kind, player })) && onClose();
  return (
    <Sheet title={t("menu.players")} onClose={onClose}>
      <ul className="player-rows">
        {state.seats.map((s) => {
          const name = names[s.id]!.realName;
          return (
            <li key={s.id}>
              <Names who={names[s.id]!} />
              <span className="player-facts">
                {t("players.stack", { stack: s.stack, bought: s.boughtIn })}
                {s.waitingRebuy > 0 && <> {t("players.waiting", { amount: s.waitingRebuy })}</>}
                {s.id === operatorId && <> {t("own.host")}</>}
                {s.left ? <> {t("own.hasLeft")}</> : gone[s.id] !== undefined && <> {t("seat.gone")}.</>}
              </span>
              {s.id === me && !s.left && (
                <>
                  <button className="button quiet" type="button" onClick={onRebuy}>
                    {t("players.rebuy")}
                  </button>
                  <button className="button quiet" type="button" onClick={() => (state.handNumber === 0 ? control.send({ type: "leave", player: me }) : setSure(me))}>
                    {t("own.leave")}
                  </button>
                </>
              )}
              {s.id !== me && seated && !s.left && (
                <button className="button quiet" type="button" aria-label={t("own.removeFor", { name })} onClick={() => setSure(s.id)}>
                  {t("own.remove")}
                </button>
              )}
              {sure === s.id && (
                <div className="sure">
                  <p>{t(s.id === me ? "own.leaveHelp" : "own.removeHelp", { name })}</p>
                  <button className="button" type="button" aria-disabled={vote !== null} onClick={() => vote === null && ask(s.id === me ? "leave" : "kick", s.id)}>
                    {t("own.askVote")}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {control.problem && (
        <p className="status problem" role="alert">
          {t(control.problem)}
        </p>
      )}
    </Sheet>
  );
}

export function InviteSheet({ code, onClose }: { code: string; onClose: () => void }) {
  const t = useText();
  return (
    <Sheet title={t("menu.invite")} onClose={onClose}>
      <p>{t("invite.help")}</p>
      <Invite code={code} />
    </Sheet>
  );
}
