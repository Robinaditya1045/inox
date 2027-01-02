import { parseCommand, type SpokenCommand } from "../speech/commands";
import type { TimedUtterance } from "../speech/moveListener";

/** At most this sure of what has two meanings, so that it is asked about. */
const ASK = 0.5;

export interface TimedHeard {
  command: SpokenCommand;
  /** The least sure word, 0 to 1. */
  confidence: number;
  /** When the speaker's first and last sounds were, on the audio clock. */
  spokeFromMs: number;
  spokeUntilMs: number;
  /** From the speaker's last sound to now. */
  delayMs: number;
}

/**
 * "Raise to hundred" is what the engine writes for "raise two hundred", and for
 * somebody who leaves out the "a" in "raise to a hundred". Only they know which.
 */
const isAmbiguous = (text: string): boolean =>
  /\bto hundred\b/.test(text.replace(/\bto to\b/g, "to two"));

/** The command in what was said, or null if it was talk. */
export function heardIn(said: TimedUtterance): TimedHeard | null {
  const command = said.tooLong ? null : parseCommand(said.text);
  if (!command) return null;
  const { spokeFromMs, spokeUntilMs, delayMs } = said;
  const confidence = Math.min(
    said.confidence,
    isAmbiguous(said.text) ? ASK : 1,
  );
  return { command, confidence, spokeFromMs, spokeUntilMs, delayMs };
}
