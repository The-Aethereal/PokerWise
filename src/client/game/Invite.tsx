import { useState } from "react";
import { encode } from "uqr";
import { useText, type TextKey } from "../i18n";

/** Three ways in: scan, type or send the link. */
export function Invite({ code, big }: { code: string; big?: boolean }) {
  const t = useText();
  const [note, setNote] = useState<TextKey | null>(null);
  const link = `${location.origin}/join/${code}`;
  const canShare = typeof navigator.share === "function";

  async function send() {
    try {
      if (canShare) await navigator.share({ url: link, title: t("invite.message") });
      else {
        await navigator.clipboard.writeText(link);
        setNote("invite.copied");
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") setNote("invite.failed");
    }
  }

  return (
    <div className={big ? "invite big" : "invite"}>
      <Qr text={link} label={t("invite.qr")} />
      <div className="invite-code">
        <span className="help">{t("invite.code")}</span>
        <strong>{code}</strong>
        {!big && (
          <button className="button quiet" type="button" onClick={send}>
            {t(canShare ? "invite.share" : "invite.copy")}
          </button>
        )}
        {note && (
          <span className="status" role="status">
            {t(note, { link })}
          </span>
        )}
      </div>
    </div>
  );
}

export function Qr({ text, label }: { text: string; label: string }) {
  const { size, data } = encode(text, { border: 2 });
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect className="card-face" width={size} height={size} />
      <path className="card-black" d={path} />
    </svg>
  );
}
