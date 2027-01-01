import React from "react";
import { useElapsed } from "../../hooks/useElapsed";
import { useGame } from "../../hooks/useGame";
import { clockNow, type ClockNow } from "../../utils/poker/clock";
import styles from "./TurnClock.module.css";

function useClock(): ClockNow | null {
  const { state, at } = useGame();
  const elapsed = useElapsed(at);
  if (!state?.clock) return null;
  return clockNow(state.clock, elapsed, state.settings.bank);
}

/** The time left to act, as a bar. */
export const ClockBar: React.FC = () => {
  const clock = useClock();
  if (!clock) return null;
  return (
    <span className={styles.bar} aria-hidden="true">
      <span
        className={styles.gone}
        style={{ transform: `scaleX(${1 - clock.left})` }}
      />
    </span>
  );
};

/** The same in seconds, and whether they come from the time bank. */
export const ClockSeconds: React.FC<{ long?: boolean }> = ({ long }) => {
  const clock = useClock();
  if (!clock) return null;
  return (
    <span className={styles.seconds}>
      {clock.seconds}
      {long ? (clock.bank ? " seconds of your time bank" : " seconds") : " s"}
    </span>
  );
};

/** Counts down to something that isn't a turn. */
export const Countdown: React.FC<{ ms: number }> = ({ ms }) => {
  const elapsed = useElapsed(useGame().at);
  return (
    <span className={styles.seconds}>
      {Math.max(Math.ceil((ms - elapsed) / 1000), 0)}
    </span>
  );
};
