import React from "react";
import styles from "./PlayingBars.module.css";

/**
 * Something is playing here right now. Decorative without a `label`; give it
 * one where nothing beside it says the same in words.
 */
export const PlayingBars: React.FC<{ label?: string }> = ({ label }) => (
  <span
    className={styles.bars}
    role={label ? "img" : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
  >
    <span />
    <span />
    <span />
  </span>
);
