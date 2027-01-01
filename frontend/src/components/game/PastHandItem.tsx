import React from "react";
import { ChevronRight } from "lucide-react";
import type { GamePot, PastHand, Street } from "../../types/game";
import { chips, signed } from "../../utils/poker/amounts";
import { list } from "../../utils/poker/cards";
import { handInWords, sayMove } from "../../utils/poker/describe";
import { PlayingCard } from "./PlayingCard";
import styles from "./HandsPanel.module.css";

const STREETS: [Street, string][] = [
  ["preflop", "Before the flop"],
  ["flop", "Flop"],
  ["turn", "Turn"],
  ["river", "River"],
];

function sayPots(hand: PastHand, userId: string): string {
  const nameOf = (seat: number) => {
    const player = hand.players.find((p) => p.seat === seat);
    return player?.id === userId ? null : (player?.name ?? "Somebody");
  };
  const say = (pot: GamePot) => {
    const names = pot.wins.map((win) => nameOf(win.seat) ?? "You");
    const verb =
      names.length > 1 ? "split" : names[0] === "You" ? "win" : "wins";
    const held = pot.name && ` with ${handInWords(pot.name)}`;
    return `${list(names)} ${verb} ${chips(pot.amount)}${held}.`;
  };
  return hand.pots
    .filter((pot) => pot.wins.length > 0)
    .map(say)
    .join(" ");
}

/** One finished hand. Cards nobody showed stay face down here too. */
export const PastHandItem: React.FC<{ hand: PastHand; userId: string }> = ({
  hand,
  userId,
}) => {
  const me = hand.players.find((player) => player.id === userId);
  const nameOf = (seat: number) => {
    const player = hand.players.find((p) => p.seat === seat);
    return player?.id === userId ? null : (player?.name ?? "Somebody");
  };
  return (
    <details className={styles.hand}>
      <summary>
        <ChevronRight size={14} className={styles.turner} aria-hidden="true" />
        <span className={styles.handText}>
          <span className={styles.handHead}>
            Hand {hand.number}
            {me && (
              <span className={styles.won}>{signed(me.after - me.before)}</span>
            )}
          </span>
          <span className={styles.outcome}>{sayPots(hand, userId)}</span>
        </span>
      </summary>
      <div className={styles.replay}>
        {hand.board.length > 0 && (
          <div className={styles.cards}>
            {hand.board.map((card) => (
              <PlayingCard key={card} card={card} />
            ))}
          </div>
        )}
        <ul className={styles.players}>
          {hand.players.map((player) => (
            <li key={player.seat}>
              <span className={styles.cards}>
                <PlayingCard card={player.cards?.[0]} />
                <PlayingCard card={player.cards?.[1]} />
              </span>
              <span className={styles.who}>
                {player.id === userId ? "You" : player.name}
              </span>
              <span className={styles.won}>
                {signed(player.after - player.before)}
              </span>
            </li>
          ))}
        </ul>
        {STREETS.map(([street, name]) => {
          const moves = hand.moves.filter((move) => move.street === street);
          if (moves.length === 0) return null;
          return (
            <div key={street} className={styles.street}>
              <h4>{name}</h4>
              <p>
                {moves
                  .map((move) => `${sayMove(move, nameOf(move.seat))}.`)
                  .join(" ")}
              </p>
            </div>
          );
        })}
      </div>
    </details>
  );
};
