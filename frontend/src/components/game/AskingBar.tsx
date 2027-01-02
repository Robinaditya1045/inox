import React from "react";
import { useGame } from "../../hooks/useGame";
import { usePressGuard } from "../../hooks/usePressGuard";
import { Button } from "../common/Button";
import styles from "./AskingBar.module.css";

/** Who would like to sit, for whoever can let them. */
export const AskingBar: React.FC = () => {
  const { state, status, host } = useGame();
  const first = state?.asking[0];
  const guard = usePressGuard(first?.id);
  if (!first) return null;
  const more = state.asking.length - 1;
  const isOff = status !== "open";
  return (
    <div className={styles.bar} role="status" {...guard}>
      <p className={styles.text}>
        <strong>{first.name}</strong> would like{" "}
        {first.seat < 0 ? "a seat" : `seat ${first.seat + 1}`}
        {more > 0 && (
          <span className={styles.more}>
            {more} more {more === 1 ? "is" : "are"} waiting
          </span>
        )}
      </p>
      <Button
        size="sm"
        variant="secondary"
        disabled={isOff}
        onClick={() => host("decline", first.id)}
      >
        Not now
      </Button>
      <Button
        size="sm"
        disabled={isOff}
        onClick={() => host("approve", first.id)}
      >
        Let them sit
      </Button>
    </div>
  );
};
