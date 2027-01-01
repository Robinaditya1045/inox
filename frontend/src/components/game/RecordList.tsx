import React from "react";
import type { PastSession } from "../../types/game";
import { myResult, ordinal } from "../../utils/gamesLobby";
import { stagger } from "../../utils/motion";
import { chips, signed } from "../../utils/poker/amounts";
import styles from "./RecordList.module.css";

const day = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** Past sessions, the newest first. */
export const RecordList: React.FC<{
  sessions: PastSession[];
  userId: string;
}> = ({ sessions, userId }) => (
  <ul className={styles.list}>
    {sessions.map((session, i) => {
      const mine = myResult(session, userId);
      return (
        <li key={session.id} className={styles.session} style={stagger(i)}>
          <div className={styles.head}>
            <span className={styles.name}>{session.name}</span>
            <span className={styles.when}>
              <time dateTime={session.started_at}>
                {day.format(new Date(session.started_at))}
              </time>
              , {chips(session.hands)} {session.hands === 1 ? "hand" : "hands"}
            </span>
          </div>
          {mine && (
            <div className={styles.result}>
              <span className={styles.won}>{signed(mine.won)}</span>
              <span className={styles.place}>
                {ordinal(mine.place)} of {mine.of}
              </span>
            </div>
          )}
          <ol className={styles.players}>
            {session.players.map((player, place) => (
              <li key={place}>
                {player.id === userId ? "You" : player.name}{" "}
                <span>{signed(player.chips - player.taken)}</span>
              </li>
            ))}
          </ol>
        </li>
      );
    })}
  </ul>
);
