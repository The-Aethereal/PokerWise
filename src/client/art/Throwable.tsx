import type { Throw } from "../../shared/config";

export function Throwable({ what }: { what: Throw }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      {what === "tomato" && (
        <>
          <circle className="av-red" cx="20" cy="22" r="14" />
          <path className="av-green" d="M20 12l-8-4 5 0-1-5 4 5 4-5-1 5h5z" />
        </>
      )}
      {what === "paper" && (
        <>
          <path className="av-white" d="M9 12l8-6 10 3 7 9-3 11-10 6-11-3-5-10z" />
          <path className="av-line" d="M13 14l6 5-3 7M27 11l-4 8 8 5M15 31l6-4" />
        </>
      )}
      {what === "flower" && (
        <>
          {[0, 72, 144, 216, 288].map((a) => (
            <circle key={a} className="av-pink" cx="20" cy="10" r="7.5" transform={`rotate(${a} 20 20)`} />
          ))}
          <circle className="av-yellow" cx="20" cy="20" r="6" />
        </>
      )}
      {what === "snowball" && (
        <>
          <circle className="av-white" cx="20" cy="20" r="14" />
          <path className="av-line" d="M12 16l3 2M24 12l2 3M18 27l4 1M28 23l2-1" />
        </>
      )}
      {what === "heart" && <path className="av-red" d="M20 35C8 26 4 20 4 13a8.5 8.5 0 0 1 16-4 8.5 8.5 0 0 1 16 4c0 7-4 13-16 22z" />}
    </svg>
  );
}
