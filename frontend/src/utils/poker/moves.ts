import type {
  GameAction,
  GameState,
  HandPlayer,
  MoveOptions,
} from "../../types/game";
import { chips } from "./amounts";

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

export type Weighed =
  | { do: "send" }
  /** Goes by itself after this long, unless it is cancelled */
  | { do: "pause"; ms: number }
  /** Waits for a yes */
  | { do: "ask"; question: string };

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

/** Whether a move goes now, in a moment, or only after a yes. */
export function weigh(
  action: GameAction,
  turn: Turn,
  source: MoveSource,
): Weighed {
  const { options, player } = turn;
  const price = cost(action, turn);

  if (price >= player.stack) {
    // "All in" against a bet that big is only a call.
    const question =
      options.call >= player.stack
        ? `Call with your last ${chips(player.stack)}?`
        : `Go all in with ${chips(player.stack)}?`;
    return { do: "ask", question };
  }
  if (source === "button") return { do: "send" };

  if (action.kind === "fold" && options.check) {
    return { do: "ask", question: "Checking is free. Fold anyway?" };
  }
  if (price * 2 > player.stack) {
    const move =
      action.kind === "call"
        ? `Call ${chips(price)}`
        : `${options.check ? "Bet" : "Raise to"} ${chips(action.to ?? 0)}`;
    return {
      do: "ask",
      question: `${move}? That’s more than half your chips.`,
    };
  }
  return { do: "pause", ms: PAUSE_MS };
}
