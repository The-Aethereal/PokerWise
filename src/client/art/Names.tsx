import type { PlayerName } from "../../shared/games";

/** The real name always shows. A nickname sits beside it. */
export function Names({ who }: { who: PlayerName }) {
  return (
    <span className="names">
      <span className="names-real">{who.realName}</span>
      {who.nickname && <span className="names-nick">{who.nickname}</span>}
    </span>
  );
}
