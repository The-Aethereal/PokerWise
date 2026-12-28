interface Props {
  x: number;
  y: number;
  r: number;
  tone?: "accent" | "text" | "bg";
}

/** One chip seen from above. The eight edge marks come from a dashed ring. */
export function Chip({ x, y, r, tone = "accent" }: Props) {
  const ring = r * 0.86;
  const dash = (2 * Math.PI * ring) / 16;
  return (
    <g className={`chip chip-${tone}`} transform={`translate(${x} ${y})`}>
      <circle className="chip-shadow" cx="1.5" cy="3" r={r} />
      <circle className="chip-body" r={r} />
      <circle className="chip-marks" r={ring} strokeWidth={r * 0.28} strokeDasharray={`${dash} ${dash}`} />
      <circle className="chip-inner" r={r * 0.6} strokeWidth={r * 0.06} />
    </g>
  );
}
