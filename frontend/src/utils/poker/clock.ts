import type { GameState } from "../../types/game";

export interface ClockNow {
  /** Whole seconds, rounded up, so that 0 means it is over */
  seconds: number;
  /** How much of it is left, 0 to 1 */
  left: number;
  /** Their time is up and the time bank runs */
  bank: boolean;
}

/** The clock `elapsed` milliseconds after the table sent it. */
export function clockNow(
  clock: NonNullable<GameState["clock"]>,
  elapsed: number,
  bankSeconds: number,
): ClockNow {
  const left = clock.left_ms - elapsed;
  if (left > 0 || clock.bank_ms === 0) {
    const ms = Math.max(left, 0);
    return {
      seconds: Math.ceil(ms / 1000),
      left: Math.min(ms / clock.of_ms, 1),
      bank: false,
    };
  }
  const ms = Math.max(clock.bank_ms + left, 0);
  return {
    seconds: Math.ceil(ms / 1000),
    left: Math.min(ms / (bankSeconds * 1000), 1),
    bank: true,
  };
}
