import type { Blinds } from "../../engine/types";
import { PLACE_MAX } from "../../shared/config";
import { useText, type TextKey } from "../i18n";
import { Rich } from "../learn/Terms";
import { NumberField } from "../NumberField";

export interface ChipDraft {
  buyIn: string;
  small: string;
  big: string;
  ante: string;
  place: string;
}

export const FIRST_CHIPS: ChipDraft = { buyIn: "500", small: "10", big: "20", ante: "0", place: "" };

/** The amounts as numbers, or what is wrong with them. */
export function readChips({ buyIn, small, big, ante }: ChipDraft): { buyIn: number; blinds: Blinds } | TextKey {
  const blinds = { smallBlind: Number(small), bigBlind: Number(big), ante: Number(ante) };
  if (blinds.smallBlind < 1 || blinds.smallBlind > blinds.bigBlind) return "setup.badBlinds";
  if (blinds.bigBlind > Number(buyIn)) return "setup.badBuyIn";
  if (blinds.ante > blinds.bigBlind) return "setup.badAnte";
  return { buyIn: Number(buyIn), blinds };
}

export function ChipFields({ draft, onChange }: { draft: ChipDraft; onChange: (draft: ChipDraft) => void }) {
  const t = useText();
  const set = (key: keyof ChipDraft) => (text: string) => onChange({ ...draft, [key]: text });
  return (
    <>
      <div className="number-grid">
        <NumberField label={t("setup.buyIn")} value={draft.buyIn} onChange={set("buyIn")} help={t("setup.buyInHelp")} />
        <NumberField label={t("setup.ante")} value={draft.ante} onChange={set("ante")} help={t("setup.anteHelp")} />
        <NumberField label={t("setup.small")} value={draft.small} onChange={set("small")} />
        <NumberField label={t("setup.big")} value={draft.big} onChange={set("big")} />
      </div>
      <p className="help">
        <Rich text={t("setup.blindsHelp")} />
      </p>
      <div className="number-field">
        <label htmlFor="place">{t("setup.place")}</label>
        <input id="place" value={draft.place} maxLength={PLACE_MAX} autoComplete="off" onChange={(e) => set("place")(e.target.value)} />
      </div>
      <p className="help">{t("setup.rebuyRule")}</p>
    </>
  );
}
