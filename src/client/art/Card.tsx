export type Suit = "spades" | "hearts" | "diamonds" | "clubs";

export const SHAPES: Record<Suit, string> = {
  spades: "M12 2C7 7 2 10.5 2 15a5 5 0 0 0 8.5 3.5L9 22h6l-1.5-3.5A5 5 0 0 0 22 15c0-4.5-5-8-10-13z",
  hearts: "M12 21.5C5 16 2 12.2 2 8.200A5.2 5.2 0 0 1 12 6a5.2 5.2 0 0 1 10 2.200c0 4-3 7.8-10 13.300z",
  diamonds: "M12 1.5 20 12l-8 10.500L4 12z",
  clubs: "M12 2a4.7 4.7 0 0 1 4.1 7A4.7 4.7 0 1 1 13.3 16.300L15 22H9l1.7-5.700A4.7 4.7 0 1 1 7.9 9 4.7 4.7 0 0 1 12 2z",
};

interface Props {
  rank: string;
  suit: Suit;
  /** Placement inside a parent <svg>. */
  x?: number;
  y?: number;
  width?: number;
  rotate?: number;
}

/** A playing card, 100 × 140 in its own units. Draw it inside an <svg>. */
export function Card({ rank, suit, x = 0, y = 0, width = 100, rotate = 0 }: Props) {
  const colour = suit === "hearts" || suit === "diamonds" ? "card-red" : "card-black";
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${width / 100})`}>
      <rect className="card-shadow" x="2" y="4" width="100" height="140" rx="9" />
      <rect className="card-face" width="100" height="140" rx="9" />
      <g className={colour}>
        <text className="card-rank" x="21" y="37" textAnchor="middle">
          {rank}
        </text>
        <path d={SHAPES[suit]} transform="translate(10 45) scale(.92)" />
        <path d={SHAPES[suit]} transform="translate(33 65) scale(2.5)" />
      </g>
    </g>
  );
}
