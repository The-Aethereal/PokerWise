import { useState } from "react";
import type { Person } from "../../ledger/types";
import type { RowInput } from "../../shared/ledger-api";
import { CloseIcon } from "../art/icons";
import { useText } from "../i18n";
import { Who } from "./common";

export interface EditRow extends Person {
  bought: string;
  final: string;
}

const digits = (text: string) => text.replace(/\D/g, "").slice(0, 8);

/** Final stacks minus buy-ins. Zero means every chip is accounted for. */
export const difference = (rows: EditRow[]) => rows.reduce((sum, r) => sum + Number(r.final) - Number(r.bought), 0);
export const toInput = (rows: EditRow[]): RowInput[] => rows.map((r) => ({ id: r.id, boughtIn: Number(r.bought), stack: Number(r.final) }));

interface Props {
  rows: EditRow[];
  onChange: (rows: EditRow[]) => void;
  /** Adds this many chips to a player's total with one tap. */
  rebuy?: number;
  /** Only these rows can be taken out again. */
  removable: (id: string) => boolean;
}

export function RowsEditor({ rows, onChange, rebuy, removable }: Props) {
  const t = useText();
  const set = (id: string, change: Partial<EditRow>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
  return (
    <ul className="edit-rows">
      {rows.map((r) => (
        <li key={r.id}>
          <div className="edit-name">
            <Who person={r} />
            {removable(r.id) && (
              <button className="icon-button" type="button" aria-label={t("setup.remove", { name: r.name })} onClick={() => onChange(rows.filter((x) => x.id !== r.id))}>
                <CloseIcon />
              </button>
            )}
          </div>
          <label>
            <span>{t("record.bought")}</span>
            <input inputMode="numeric" autoComplete="off" aria-label={t("record.boughtFor", { name: r.name })} value={r.bought} onChange={(e) => set(r.id, { bought: digits(e.target.value) })} />
          </label>
          <label>
            <span>{t("record.final")}</span>
            <input inputMode="numeric" autoComplete="off" aria-label={t("record.finalFor", { name: r.name })} value={r.final} onChange={(e) => set(r.id, { final: digits(e.target.value) })} />
          </label>
          {rebuy !== undefined && (
            <button className="button quiet" type="button" aria-label={t("record.rebuyFor", { name: r.name, amount: rebuy })} onClick={() => set(r.id, { bought: String(Number(r.bought) + rebuy) })}>
              {t("record.rebuy", { amount: rebuy })}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function DifferenceLine({ rows }: { rows: EditRow[] }) {
  const t = useText();
  const off = difference(rows);
  return (
    <p className={off === 0 ? "status" : "status problem"} role="status">
      {off === 0 ? t("record.matches") : t(off > 0 ? "record.tooMany" : "record.tooFew", { amount: Math.abs(off) })}
    </p>
  );
}

/** Picks one more person who has signed in. */
export function AddPerson({ names, taken, onAdd }: { names: Record<string, { realName: string }>; taken: string[]; onAdd: (who: Person) => void }) {
  const t = useText();
  const [who, setWho] = useState("");
  const free = Object.entries(names)
    .filter(([id]) => !taken.includes(id))
    .sort(([, a], [, b]) => a.realName.localeCompare(b.realName));
  if (free.length === 0) return <p className="help">{t("setup.missing", { address: location.host })}</p>;
  return (
    <div className="add-person">
      <label htmlFor="add-person">{t("record.add")}</label>
      <select id="add-person" value={who} onChange={(e) => setWho(e.target.value)}>
        <option value="">
          {t("players.choose")}
        </option>
        {free.map(([id, n]) => (
          <option key={id} value={id}>
            {n.realName}
          </option>
        ))}
      </select>
      <button
        className="button quiet"
        type="button"
        aria-disabled={!who}
        onClick={() => {
          if (!who) return;
          onAdd({ id: who, name: names[who]!.realName });
          setWho("");
        }}
      >
        {t("record.addNow")}
      </button>
    </div>
  );
}
