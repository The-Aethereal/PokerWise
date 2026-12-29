import { rankOf } from "../../cards/cards";
import { useText, type TextKey } from "../i18n";
import { SHAPES } from "./Card";

const SUIT = { s: "spades", h: "hearts", d: "diamonds", c: "clubs" } as const;
type SuitLetter = keyof typeof SUIT;

/** A face-up card, drawn so that rank and suit stay readable when it is very small. */
export function Face({ card }: { card: string }) {
  const t = useText();
  const suit = SUIT[card[1] as SuitLetter];
  const rank = card[0] === "T" ? "10" : card[0]!;
  return (
    <svg className={`face ${suit === "hearts" || suit === "diamonds" ? "card-red" : "card-black"}`} viewBox="0 0 50 70" role="img" aria-label={cardName(t, card)}>
      <rect className="card-face" width="50" height="70" rx="6" />
      <text className="face-rank" x="25" y="33" textAnchor="middle">
        {rank}
      </text>
      <path d={SHAPES[suit]} transform="translate(12 38) scale(1.08)" />
    </svg>
  );
}

export function Back() {
  return (
    <svg className="face" viewBox="0 0 50 70" aria-hidden="true">
      <rect className="card-face" width="50" height="70" rx="6" />
      <rect className="card-back" x="4" y="4" width="42" height="62" rx="4" />
      <path className="card-back-line" d="M4 20 20 4M4 36 36 4M4 52 46 10M10 62 46 26M26 62 46 42" />
      <circle className="swatch-accent" cx="25" cy="35" r="8" />
    </svg>
  );
}

export function cardName(t: ReturnType<typeof useText>, card: string): string {
  return t("card.name", { rank: t(`rank.${rankOf(card)}` as TextKey), suit: t(`suit.${card[1]}` as TextKey) });
}
