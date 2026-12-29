import { Card } from "./Card";
import { Chip } from "./Chip";

function Phone({ x, y, tilt = 0 }: { x: number; y: number; tilt?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt})`}>
      <rect className="device" x="-17" y="-32" width="34" height="64" rx="6" />
      <rect className="felt" x="-13" y="-25" width="26" height="50" rx="13" />
      <circle className="swatch-accent" cy="-3" r="5" />
      <rect className="device-line" x="-7" y="13" width="14" height="4" rx="2" />
    </g>
  );
}

const around = (n: number) => Array.from({ length: n }, (_, i) => (2 * Math.PI * i) / n);

const SCENES = {
  together: (
    <>
      <rect className="rail" x="48" y="24" width="104" height="62" rx="31" />
      <rect className="felt" x="54" y="30" width="92" height="50" rx="25" />
      {around(6).map((a) => (
        <circle key={a} className="person" cx={100 + 68 * Math.cos(a)} cy={55 + 45 * Math.sin(a)} r="9" />
      ))}
    </>
  ),
  apart: (
    <>
      <path className="signal" d="M58 40 Q100 4 142 40" />
      <Phone x={42} y={64} tilt={-8} />
      <Phone x={158} y={64} tilt={8} />
    </>
  ),
  cards: (
    <>
      <Card rank="Q" suit="hearts" x={58} y={24} width={54} rotate={-10} />
      <Card rank="K" suit="spades" x={98} y={14} width={54} rotate={8} />
    </>
  ),
  chips: (
    <>
      <Chip x={72} y={62} r={26} tone="text" />
      <Chip x={128} y={62} r={26} tone="bg" />
      <Chip x={100} y={40} r={26} />
    </>
  ),
  laptop: (
    <>
      <rect className="device" x="46" y="12" width="108" height="72" rx="7" />
      <rect className="felt" x="54" y="20" width="92" height="56" rx="26" />
      <circle className="swatch-accent" cx="100" cy="48" r="8" />
      <path className="device" d="M32 88h136l-8 10H40z" />
    </>
  ),
  rebuy: (
    <>
      <Chip x={62} y={66} r={24} tone="text" />
      <Chip x={62} y={56} r={24} />
      <path className="chain" d="M100 58h26M113 45v26" />
      <Chip x={160} y={60} r={24} />
    </>
  ),
  open: (
    <>
      <rect className="device" x="34" y="14" width="132" height="82" rx="8" />
      <path className="device-lines" d="M50 36l-10 10 10 10M150 36l10 10-10 10M110 28l-18 38" transform="translate(0 6)" />
    </>
  ),
  onePhone: <Phone x={100} y={55} />,
  ownPhones: (
    <>
      <Phone x={48} y={60} tilt={-10} />
      <Phone x={152} y={60} tilt={10} />
      <Phone x={100} y={52} />
    </>
  ),
};

export function Scene({ name }: { name: keyof typeof SCENES }) {
  return (
    <svg className="scene" viewBox="0 0 200 110" aria-hidden="true">
      {SCENES[name]}
    </svg>
  );
}
