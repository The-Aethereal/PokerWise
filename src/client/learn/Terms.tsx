import { Fragment, useState } from "react";
import { useText, type TextKey } from "../i18n";
import english from "../languages/en.json";
import { Sheet } from "../Sheet";

/** Every poker word with an entry in the glossary, in the order the language file lists them. */
export const TERMS = Object.keys(english)
  .filter((k) => k.startsWith("term.") && k.endsWith(".name"))
  .map((k) => k.split(".")[1]!);

/** Text where [[raise|raises]] shows as "raises" and explains itself when tapped. */
export function Rich({ text }: { text: string }) {
  const t = useText();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {text.split(/(\[\[[^\]]+\]\])/).map((part, i) => {
        const [, term, shown] = /^\[\[(\w+)(?:\|([^\]]+))?\]\]$/.exec(part) ?? [];
        if (!term) return <Fragment key={i}>{part}</Fragment>;
        return (
          <button key={i} type="button" className="term" onClick={() => setOpen(term)}>
            {shown ?? t(`term.${term}.name` as TextKey).toLocaleLowerCase()}
          </button>
        );
      })}
      {open && (
        <Sheet title={t(`term.${open}.name` as TextKey)} onClose={() => setOpen(null)}>
          <p>{t(`term.${open}.text` as TextKey)}</p>
        </Sheet>
      )}
    </>
  );
}
