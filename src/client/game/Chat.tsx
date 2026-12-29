import { useEffect, useRef, useState } from "react";
import { CHAT_MAX } from "../../shared/config";
import type { ChatMessage, PlayerName } from "../../shared/games";
import { useText } from "../i18n";
import { Sheet } from "../Sheet";
import type { GameControl } from "./useGame";

const QUICK = ["👍", "👏", "😂", "😮", "😭", "🔥"];

export function ChatSheet({ control, me, onClose }: { control: GameControl; me: string; onClose: () => void }) {
  const t = useText();
  const { game, chat, problem } = control;
  const [text, setText] = useState("");
  const end = useRef<HTMLLIElement>(null);
  const seated = game.state.seats.some((s) => s.id === me && !s.left) && game.mode === "real-cards-own-phones";
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" }); // newer browsers return a promise here, which must not reach React
  }, [chat.length]);
  const say = async (what: string) => what.trim() !== "" && (await control.send({ type: "chat", text: what }));
  return (
    <Sheet title={t("chat.title")} onClose={onClose}>
      <p className="help">{t("chat.help")}</p>
      <ol className="chat" aria-live="polite">
        {chat.length === 0 && <li className="help">{t("chat.empty")}</li>}
        {chat.map((m, i) => (
          <li key={m.seq} ref={i === chat.length - 1 ? end : null} className={m.by === me ? "mine" : undefined}>
            <span className="chat-name">{game.names[m.by]?.realName}</span>
            <span>{m.text}</span>
          </li>
        ))}
      </ol>
      {seated && (
        <>
          <div className="quick">
            {QUICK.map((q) => (
              <button key={q} type="button" onClick={() => void say(q)}>
                {q}
              </button>
            ))}
          </div>
          <form
            className="field-row"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await say(text)) setText("");
            }}
          >
            <input aria-label={t("chat.label")} value={text} maxLength={CHAT_MAX} autoComplete="off" onChange={(e) => setText(e.target.value)} />
            <button className="button" type="submit">
              {t("chat.send")}
            </button>
          </form>
        </>
      )}
      {problem && (
        <p className="status problem" role="alert">
          {t(problem)}
        </p>
      )}
    </Sheet>
  );
}

/** The newest message from someone else, for a few seconds. */
export function ChatToast({ chat, me, names }: { chat: ChatMessage[]; me: string; names: Record<string, PlayerName> }) {
  const last = chat.at(-1);
  const seen = useRef(last?.seq ?? 0);
  const [shown, setShown] = useState<ChatMessage | null>(null);
  useEffect(() => {
    if (!last || last.seq <= seen.current) return;
    seen.current = last.seq;
    if (last.by === me || Date.now() - last.at > 60_000) return;
    setShown(last);
    const timer = setTimeout(() => setShown(null), 4000);
    return () => clearTimeout(timer);
  }, [last, me]);
  if (!shown) return null;
  return (
    <p className="toast" role="status">
      <strong>{names[shown.by]?.realName}</strong> {shown.text}
    </p>
  );
}
