import type { ReactNode } from "react";
import { useText, type TextKey } from "../i18n";

const Eyes = ({ y = 19, gap = 7, r = 2.2 }: { y?: number; gap?: number; r?: number }) => (
  <>
    <circle className="av-ink" cx={20 - gap} cy={y} r={r} />
    <circle className="av-ink" cx={20 + gap} cy={y} r={r} />
  </>
);

/** Twelve small faces, drawn from simple shapes. Number 0 is the player's initial instead. */
const FACES: { name: string; draw: ReactNode }[] = [
  {
    name: "fox",
    draw: (
      <>
        <path className="av-orange" d="M6 5l9 6h10l9-6 1 17c0 8-7 13-15 13S5 30 5 22z" />
        <path className="av-cream" d="M20 35c-8 0-15-5-15-13l9 2 6 6 6-6 9-2c0 8-7 13-15 13z" />
        <Eyes />
        <circle className="av-ink" cx="20" cy="30" r="2.4" />
      </>
    ),
  },
  {
    name: "cat",
    draw: (
      <>
        <path className="av-grey" d="M7 4l8 7h10l8-7v18a13 13 0 0 1-26 0z" />
        <Eyes />
        <path className="av-pink" d="M18 25h4l-2 3z" />
        <path className="av-line" d="M4 24l8 1M4 29l8-1M36 24l-8 1M36 29l-8-1" />
      </>
    ),
  },
  {
    name: "owl",
    draw: (
      <>
        <path className="av-brown" d="M7 5l6 4h14l6-4v17a13 13 0 0 1-26 0z" />
        <circle className="av-cream" cx="13.5" cy="18" r="6.5" />
        <circle className="av-cream" cx="26.5" cy="18" r="6.5" />
        <Eyes y={18} gap={6.5} r={3} />
        <path className="av-yellow" d="M17.5 23h5L20 28z" />
      </>
    ),
  },
  {
    name: "bear",
    draw: (
      <>
        <circle className="av-brown" cx="9" cy="10" r="5" />
        <circle className="av-brown" cx="31" cy="10" r="5" />
        <circle className="av-brown" cx="20" cy="21" r="14" />
        <ellipse className="av-cream" cx="20" cy="27" rx="7" ry="5.5" />
        <Eyes y={18} />
        <ellipse className="av-ink" cx="20" cy="25" rx="2.8" ry="2" />
      </>
    ),
  },
  {
    name: "panda",
    draw: (
      <>
        <circle className="av-ink" cx="8.5" cy="9.5" r="5" />
        <circle className="av-ink" cx="31.5" cy="9.5" r="5" />
        <circle className="av-white" cx="20" cy="21" r="14" />
        <ellipse className="av-ink" cx="13" cy="19" rx="4" ry="5" transform="rotate(20 13 19)" />
        <ellipse className="av-ink" cx="27" cy="19" rx="4" ry="5" transform="rotate(-20 27 19)" />
        <circle className="av-white" cx="13.5" cy="19" r="1.5" />
        <circle className="av-white" cx="26.5" cy="19" r="1.5" />
        <ellipse className="av-ink" cx="20" cy="27" rx="2.5" ry="1.8" />
      </>
    ),
  },
  {
    name: "frog",
    draw: (
      <>
        <circle className="av-green" cx="11" cy="11" r="6" />
        <circle className="av-green" cx="29" cy="11" r="6" />
        <ellipse className="av-green" cx="20" cy="23" rx="15" ry="12" />
        <circle className="av-white" cx="11" cy="11" r="3.8" />
        <circle className="av-white" cx="29" cy="11" r="3.8" />
        <Eyes y={11} gap={9} />
        <path className="av-line" d="M11 25q9 7 18 0" />
      </>
    ),
  },
  {
    name: "rabbit",
    draw: (
      <>
        <ellipse className="av-white" cx="14" cy="9" rx="4" ry="9" />
        <ellipse className="av-white" cx="26" cy="9" rx="4" ry="9" />
        <ellipse className="av-pink" cx="14" cy="10" rx="1.8" ry="6" />
        <ellipse className="av-pink" cx="26" cy="10" rx="1.8" ry="6" />
        <circle className="av-white" cx="20" cy="25" r="12" />
        <Eyes y={23} gap={5} />
        <path className="av-pink" d="M18 27h4l-2 2.5z" />
      </>
    ),
  },
  {
    name: "penguin",
    draw: (
      <>
        <ellipse className="av-ink" cx="20" cy="20" rx="14" ry="16" />
        <path className="av-white" d="M20 15c-3-5-11-3-11 4 0 9 6 16 11 16s11-7 11-16c0-7-8-9-11-4z" />
        <Eyes y={18} gap={5} />
        <path className="av-orange" d="M15.5 22h9L20 27z" />
      </>
    ),
  },
  {
    name: "robot",
    draw: (
      <>
        <path className="av-line" d="M20 9V4" />
        <circle className="av-yellow" cx="20" cy="4" r="2.5" />
        <rect className="av-blue" x="6" y="9" width="28" height="24" rx="6" />
        <rect className="av-white" x="10" y="14" width="20" height="8" rx="4" />
        <Eyes y={18} gap={5} />
        <path className="av-line" d="M13 28h14" />
      </>
    ),
  },
  {
    name: "ghost",
    draw: (
      <>
        <path className="av-white" d="M7 34V18a13 13 0 0 1 26 0v16l-4.5-3.5L24 34l-4-3.5L16 34l-4.5-3.5z" />
        <Eyes y={17} gap={5} r={2.6} />
        <ellipse className="av-ink" cx="20" cy="24" rx="2.5" ry="3.5" />
      </>
    ),
  },
  {
    name: "octopus",
    draw: (
      <>
        <path className="av-pink" d="M6 17a14 13 0 0 1 28 0v11c0 5-4 5-4 1 0 6-5 6-5 1 0 6-5 6-5 0 0 6-5 6-5 0 0 5-5 5-5-1 0 4-4 4-4-1z" />
        <Eyes y={17} gap={5} r={2.6} />
        <path className="av-line" d="M16 23q4 3 8 0" />
      </>
    ),
  },
  {
    name: "lion",
    draw: (
      <>
        <circle className="av-orange" cx="20" cy="20" r="17" />
        <circle className="av-yellow" cx="20" cy="21" r="12" />
        <Eyes y={19} gap={5} />
        <path className="av-ink" d="M17.5 23.5h5L20 26.5z" />
        <path className="av-line" d="M20 26v2q-3 3-5 0M20 28q3 3 5 0" />
      </>
    ),
  },
];

export function Avatar({ number }: { number: number }) {
  return (
    <svg className="avatar" viewBox="0 0 40 40" aria-hidden="true">
      {FACES[number - 1]?.draw}
    </svg>
  );
}

export const avatarName = (t: ReturnType<typeof useText>, number: number): string => t(`avatar.${FACES[number - 1]?.name ?? "initial"}` as TextKey);
