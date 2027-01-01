import React from "react";
import type { CardName } from "../../types/game";
import { readCard, type Suit } from "../../utils/poker/cards";
import styles from "./PlayingCard.module.css";

// Drawn rather than typed: phones turn the characters into emoji.
const SUIT_PATHS: Record<Suit, string> = {
  spades:
    "M12 2.5c3 4 8.500 7 8.500 11.400 0 2.600-1.900 4.300-4.100 4.300-1.200 0-2.300-.5-3.100-1.400.2 2 .9 3.400 2.200 4.700h-7c1.300-1.300 2-2.700 2.200-4.700-.8.9-1.900 1.400-3.100 1.400-2.200 0-4.100-1.700-4.100-4.300C3.500 9.500 9 6.500 12 2.500z",
  hearts:
    "M12 21s-8.500-5.600-8.500-11.600C3.500 6 5.900 4 8.200 4c1.700 0 3 .9 3.800 2.400C12.800 4.900 14.100 4 15.800 4c2.300 0 4.700 2 4.700 5.400C20.500 15.400 12 21 12 21z",
  diamonds: "M12 2.500 19.500 12 12 21.500 4.500 12z",
  clubs:
    "M12 2.800a4.300 4.300 0 0 1 3.600 6.600 4.300 4.300 0 1 1-2.300 7.900c.2 1.700.9 3 2.200 4.200h-7c1.300-1.200 2-2.500 2.200-4.200a4.300 4.300 0 1 1-2.300-7.900A4.300 4.300 0 0 1 12 2.800z",
};

/** A card, or its back when it isn't ours to see. Its width is --card-width. */
export const PlayingCard: React.FC<{ card?: CardName }> = ({ card }) => {
  if (!card) return <span className={styles.back} aria-hidden="true" />;
  const { rank, suit, name } = readCard(card);
  return (
    <span
      className={`${styles.face} ${styles[suit]}`}
      role="img"
      aria-label={name}
    >
      <span className={styles.rank} aria-hidden="true">
        {rank}
      </span>
      <svg viewBox="0 0 24 24" className={styles.suit} aria-hidden="true">
        <path d={SUIT_PATHS[suit]} />
      </svg>
    </span>
  );
};
