import type {
  GameAction,
  GameState,
  HandPlayer,
  MoveOptions,
} from "../../types/game";
import { chips } from "./amounts";
import { lowerFirst, sayAction } from "./describe";

/** A decision the table is waiting for, and it is mine. */
export interface Turn {
  hand: number;
  turn: number;
  options: MoveOptions;
  player: HandPlayer;
}

export function myTurn(state: GameState | null): Turn | null {
  const hand = state?.hand;
  const options = state?.me.options;
  const player = hand?.players.find((p) => p.seat === state?.me.seat);
  if (!hand || !options || !player) return null;
  return { hand: hand.number, turn: hand.turn, options, player };
}

/** Where a move came from. Buttons are pressed on purpose; keys and words slip. */
export type MoveSource = "button" | "key" | "voice";

/** How a player wants their spoken moves to go: at once, after a moment, or after a yes. */
export type VoiceStyle = "now" | "pause" | "ask";

export interface HowSaid {
  style?: VoiceStyle;
  /** It may have been something else */
  isUnclear?: boolean;
}

/** Waits for a yes. */
export interface Question {
  question: string;
  /**
   * For the dealer's voice, if that says it differently. It can come back through the
   * microphone, and any beginning of it alone, so none of them may be a command.
   */
  aloud?: string;
  /** Only to know whether the words were heard right, so any yes will do */
  isCheck?: true;
}

export type Weighed =
  | { do: "send" }
  /** Goes by itself after this long, unless it is cancelled */
  | { do: "pause"; ms: number }
  | ({ do: "ask" } & Question);

const PAUSE_MS = 700;

/** What one key for both means. */
export const checkOrCall = (o: MoveOptions): GameAction => ({
  kind: o.check ? "check" : "call",
});

/** Chips a move takes from somebody's stack. */
function cost(action: GameAction, { options, player }: Turn): number {
  switch (action.kind) {
    case "call":
      return options.call;
    case "all-in":
      return player.stack;
    case "bet":
    case "raise":
      return (action.to ?? 0) - player.bet;
    default:
      return 0;
  }
}

/**
 * The dealer's question about a move. Cut short, as loudspeakers bring it back, "Shall I…" was
 * heard as "shove", "Did you say…" as "yes" and "Call with…" as "call". This one was never a
 * command in 180 tries with ten voices.
 */
const wants = (move: string) => `Do you want to ${lowerFirst(move)}?`;

/** Whether a move goes now, in a moment, or only after a yes. */
export function weigh(
  action: GameAction,
  turn: Turn,
  source: MoveSource,
  { style = "pause", isUnclear = false }: HowSaid = {},
): Weighed {
  const { options, player } = turn;
  const price = cost(action, turn);

  const words = sayAction(action, options);
  const isCostly = price * 2 > player.stack;
  const costs = "That’s more than half your chips.";

  if (price >= player.stack) {
    // "All in" against a bet that big is only a call.
    const all =
      options.call >= player.stack
        ? `Call with your last ${chips(player.stack)}`
        : `Go all in with ${chips(player.stack)}`;
    return { do: "ask", question: `${all}?`, aloud: wants(all) };
  }
  if (source === "button") return { do: "send" };

  if (action.kind === "fold" && options.check) {
    return {
      do: "ask",
      question: "Checking is free. Fold anyway?",
      aloud: `${wants("Fold")} It’s free to check.`,
    };
  }
  if (isUnclear) {
    return {
      do: "ask",
      question: `Did you say ${lowerFirst(words)}?`,
      aloud: isCostly ? `${wants(words)} ${costs}` : wants(words),
      ...(!isCostly && { isCheck: true }),
    };
  }
  if (style === "now") return { do: "send" };
  if (isCostly) {
    const question = `${words}? ${costs}`;
    return { do: "ask", question, aloud: `${wants(words)} ${costs}` };
  }
  if (style === "ask") {
    return {
      do: "ask",
      question: `${words}?`,
      aloud: wants(words),
      isCheck: true,
    };
  }
  return { do: "pause", ms: PAUSE_MS };
}
