import React from "react";
import type { Standings } from "../../types/game";
import { chips, signed } from "../../utils/poker/amounts";
import styles from "./HandsPanel.module.css";

/** Chips against what each person has taken, whoever is furthest ahead first. */
export const StandingsTable: React.FC<{
  standings: Standings;
  userId: string;
}> = ({ standings, userId }) => (
  <ol className={styles.standings}>
    {[...standings.players]
      .sort((a, b) => b.chips - b.taken - (a.chips - a.taken))
      .map((player) => (
        <li key={player.user} className={styles.standing}>
          <span className={styles.who}>
            {player.user === userId ? "You" : player.name}
          </span>
          <span className={styles.stack}>{chips(player.chips)}</span>
          <span className={styles.won}>
            {signed(player.chips - player.taken)}
          </span>
        </li>
      ))}
  </ol>
);
