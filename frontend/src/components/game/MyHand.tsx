import React from "react";
import { useGame } from "../../hooks/useGame";
import { PlayingCard } from "./PlayingCard";
import styles from "./MyHand.module.css";

/** My two cards, large, and what they make with the board. */
export const MyHand: React.FC = () => {
  const { state } = useGame();
  const { hand, me } = state ?? {};
  const player = hand?.players.find(
    (p) => p.seat === me?.seat && p.id === me?.id,
  );
  const cards = player && hand?.cards[player.seat];
  if (!cards) return null;
  return (
    <div
      className={`${styles.hand} ${player.folded ? styles.folded : ""}`}
      role="group"
      aria-label="Your cards"
    >
      <span key={hand?.number} className={styles.cards}>
        <PlayingCard card={cards[0]} />
        <PlayingCard card={cards[1]} />
      </span>
      <span className={styles.name}>
        {player.folded ? "Folded" : hand?.names[player.seat]}
      </span>
    </div>
  );
};
