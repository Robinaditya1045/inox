import React from "react";
import { Spade } from "lucide-react";
import { useGame } from "../../hooks/useGame";
import type { GameState } from "../../types/game";
import type { VoicePeer } from "../../types/rtc";
import { chips } from "../../utils/poker/amounts";
import {
  seatSpots,
  TABLE_SIZE,
  type TableShape,
} from "../../utils/poker/seats";
import { PlayingCard } from "./PlayingCard";
import { Seat } from "./Seat";
import styles from "./PokerTable.module.css";

/** The pots and the board. */
const Middle: React.FC<{ state: GameState }> = ({ state }) => {
  const { hand, settings } = state;
  if (!hand) {
    return (
      <div className={styles.middle}>
        <Spade size={28} className={styles.emblem} aria-hidden="true" />
        <p className={styles.stakes}>
          Blinds {chips(settings.small)} / {chips(2 * settings.small)}
        </p>
      </div>
    );
  }
  const total = hand.pots.reduce((sum, pot) => sum + pot.amount, 0);

  return (
    <div className={styles.middle}>
      <p className={styles.pot}>
        Pot <strong>{chips(total)}</strong>
      </p>
      {hand.pots.length > 1 && (
        <p className={styles.pots}>
          {hand.pots.map((pot, i) => (
            <span key={i}>
              {i === 0 ? "Main" : "Side"} {chips(pot.amount)}
            </span>
          ))}
        </p>
      )}
      <ol className={styles.board} aria-label="Board">
        {[0, 1, 2, 3, 4].map((i) => (
          <li key={`${hand.number}.${i}`} className={styles.slot}>
            {hand.board[i] && (
              <span className={styles.dealt}>
                <PlayingCard card={hand.board[i]} />
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
};

interface PokerTableProps {
  shape: TableShape;
  /** Who is in the call, by user */
  peers: ReadonlyMap<string, VoicePeer>;
  speakingIds: ReadonlySet<string>;
  onSit: (seat: number) => void;
}

/** The table from above, always drawn at the same size. Its frame scales it. */
export const PokerTable: React.FC<PokerTableProps> = ({
  shape,
  peers,
  speakingIds,
  onSit,
}) => {
  const { state } = useGame();
  if (!state) return null;
  const spots = seatSpots(state.seats.length, state.me.seat, shape);
  const { w, h } = TABLE_SIZE[shape];

  return (
    <div
      className={styles.table}
      data-shape={shape}
      style={{ width: w, height: h }}
    >
      <div className={styles.felt} aria-hidden="true" />
      <Middle state={state} />
      <ol className={styles.seats} aria-label="Seats">
        {spots.map(({ x, y }, seat) => {
          const id = state.seats[seat]?.id ?? "";
          return (
            <Seat
              key={seat}
              seat={seat}
              style={{ left: `${x}%`, top: `${y}%` }}
              peer={peers.get(id)}
              isSpeaking={speakingIds.has(id)}
              onSit={onSit}
            />
          );
        })}
      </ol>
    </div>
  );
};
