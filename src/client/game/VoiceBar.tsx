import type { GameView, VoiceMember } from "../../shared/games";
import { useText } from "../i18n";
import type { Voice } from "./voice";

/** Joining by choice, muted at first, and clear about who cannot be reached. */
export function VoiceBar({ voice, members, game }: { voice: Voice; members: VoiceMember[]; game: GameView }) {
  const t = useText();
  const name = (id: string) => game.names[id]?.realName ?? "";
  const { state, muted, unreachable } = voice;
  if (state !== "on") {
    return (
      <div className="voice-bar">
        <button className="link-button" type="button" aria-disabled={state === "starting"} onClick={voice.join}>
          {t(state === "starting" ? "voice.starting" : members.length > 0 ? "voice.joinOthers" : "voice.join", { count: members.length })}
        </button>
        {(state === "no_microphone" || state === "failed") && (
          <p className="status problem" role="alert">
            {t(`voice.${state}`)}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="voice-bar on">
      <p>{members.length > 1 ? t("voice.with", { names: members.map((m) => t(m.muted ? "voice.mutedName" : "voice.openName", { name: name(m.id) })).join(", ") }) : t("voice.alone")}</p>
      <div className="button-row">
        <button className={muted ? "button" : "button quiet"} type="button" aria-pressed={muted} onClick={voice.toggleMute}>
          {t(muted ? "voice.unmute" : "voice.mute")}
        </button>
        <button className="button quiet" type="button" onClick={voice.leave}>
          {t("voice.leave")}
        </button>
      </div>
      {unreachable.length > 0 && (
        <p className="status problem" role="alert">
          {t("voice.unreachable", { names: unreachable.map(name).join(", ") })}
        </p>
      )}
    </div>
  );
}
