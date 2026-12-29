import { Avatar } from "./Avatar";
import type { Me } from "../../shared/api";

function initial(text: string): string {
  return [...new Intl.Segmenter().segment(text)][0]?.segment.toLocaleUpperCase() ?? "";
}

/** How a player appears at a table: a chip with their initial, then nickname and real name. */
export function Seat({ player }: { player: Pick<Me, "nickname" | "realName" | "avatar"> }) {
  return (
    <div className="seat">
      {player.avatar > 0 ? (
        <span className="seat-face">
          <Avatar number={player.avatar} />
        </span>
      ) : (
        <span className="seat-chip" aria-hidden="true">
          {initial(player.nickname ?? player.realName)}
        </span>
      )}
      <span className="seat-names">
        <span className="seat-main">{player.nickname ?? player.realName}</span>
        {player.nickname && <span className="seat-real">{player.realName}</span>}
      </span>
    </div>
  );
}
