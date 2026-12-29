import type { NewGameBody } from "../../shared/games";
import { PLACE_MAX } from "../../shared/config";
import { useText, type TextKey } from "../i18n";
import { Rich } from "../learn/Terms";
import { Toggle } from "../Toggle";
import { NumberField } from "../NumberField";

export interface ChipDraft {
  buyIn: string;
  small: string;
  big: string;
  ante: string;
  place: string;
  tournament: boolean;
  minutes: string;
  rebuys: boolean;
  straddles: boolean;
  twice: boolean;
}

export const FIRST_CHIPS: ChipDraft = { buyIn: "500", small: "10", big: "20", ante: "0", place: "", tournament: false, minutes: "10", rebuys: false, straddles: false, twice: false };

type Settings = Omit<NewGameBody, "mode" | "players" | "firstDealer" | "voice">;

/** The amounts as numbers, or what is wrong with them. */
export function readChips(draft: ChipDraft): Settings | TextKey {
  const { buyIn, small, big, ante, place, tournament, minutes, rebuys, straddles, twice } = draft;
  const blinds = { smallBlind: Number(small), bigBlind: Number(big), ante: Number(ante) };
  if (blinds.smallBlind < 1 || blinds.smallBlind > blinds.bigBlind) return "setup.badBlinds";
  if (blinds.bigBlind > Number(buyIn)) return "setup.badBuyIn";
  if (blinds.ante > blinds.bigBlind) return "setup.badAnte";
  if (tournament && (Number(minutes) < 1 || Number(minutes) > 60)) return "setup.badMinutes";
  return { buyIn: Number(buyIn), blinds, place, tournament: tournament ? { minutes: Number(minutes), rebuys } : null, straddles: straddles && !tournament, twice };
}

export function ChipFields({ draft, onChange, asksTwice }: { draft: ChipDraft; onChange: (draft: ChipDraft) => void; asksTwice?: boolean }) {
  const t = useText();
  const set = <K extends keyof ChipDraft>(key: K) => (text: ChipDraft[K]) => onChange({ ...draft, [key]: text });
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
      {!draft.tournament && <p className="help">{t("setup.rebuyRule")}</p>}
      <div className="toggles">
        <Toggle on={draft.tournament} onChange={set("tournament")} text={t("setup.tournament")} help={t("setup.tournamentHelp")} />
        {draft.tournament ? (
          <>
            <NumberField label={t("setup.minutes")} value={draft.minutes} onChange={set("minutes")} />
            <Toggle on={draft.rebuys} onChange={set("rebuys")} text={t("setup.rebuys")} help={t("setup.rebuysHelp")} />
          </>
        ) : (
          <Toggle on={draft.straddles} onChange={set("straddles")} text={t("setup.straddles")} help={t("setup.straddlesHelp")} />
        )}
        {asksTwice && <Toggle on={draft.twice} onChange={set("twice")} text={t("setup.twice")} help={t("setup.twiceHelp")} />}
      </div>
    </>
  );
}
