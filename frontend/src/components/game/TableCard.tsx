import React from "react";
import { Link } from "react-router-dom";
import { Lock, Users } from "lucide-react";
import type { TableInfo } from "../../types/game";
import { roomPath, sayFriends } from "../../utils/gamesLobby";
import { stagger } from "../../utils/motion";
import { chips } from "../../utils/poker/amounts";
import { seatSpots } from "../../utils/poker/seats";
import { Badge } from "../common/Badge";
import styles from "./TableCard.module.css";

/** The table from above, with a chair filled for everyone who sits there. */
const TablePicture: React.FC<{ seats: number; taken: number }> = ({
  seats,
  taken,
}) => (
  <span className={styles.picture} aria-hidden="true">
    <span className={styles.felt} />
    {seatSpots(seats, -1, "wide").map(({ x, y }, i) => (
      <span
        key={i}
        className={`${styles.chair} ${i < taken ? styles.taken : ""}`}
        style={{ left: `${x}%`, top: `${y}%` }}
      />
    ))}
  </span>
);

export const TableCard: React.FC<{
  table: TableInfo;
  /** Names of friends who sit there */
  friends: string[];
  index: number;
}> = ({ table, friends, index }) => {
  const { seats, small, ante } = table.settings;
  const taken = table.players.length;

  return (
    <Link
      to={roomPath(table.id, "game")}
      className={styles.card}
      style={stagger(index)}
    >
      <TablePicture seats={seats} taken={taken} />
      <span className={styles.text}>
        <span className={styles.name}>
          <span className={styles.nameText}>{table.name}</span>
          {table.is_private && <Lock size={13} aria-label="Private" />}
        </span>
        <span className={styles.meta}>
          Blinds {chips(small)} / {chips(2 * small)}
          {ante > 0 && `, ante ${chips(ante)}`}
        </span>
        <span className={styles.meta}>
          {taken === 0
            ? "Nobody is sitting"
            : taken >= seats
              ? `All ${seats} seats taken`
              : `${taken} of ${seats} seats`}
        </span>
        {(table.playing || friends.length > 0) && (
          <span className={styles.now}>
            {table.playing && (
              <Badge variant="live">Playing hand {chips(table.hand)}</Badge>
            )}
            {friends.length > 0 && (
              <span className={styles.friends}>
                <Users size={13} aria-hidden="true" />
                {sayFriends(friends)}
              </span>
            )}
          </span>
        )}
      </span>
    </Link>
  );
};
