// What the dealer's voice says. Everything in it is on the screen as well.
import type { GameState } from "../../types/game";
import { sayResult, sayTurn } from "./describe";
import { myTurn } from "./moves";

const isOver = (state: GameState) => state.hand?.stage === "over";

/**
 * What to tell me now that the table has changed: that it is my turn, or who won. Null if
 * that is nothing new, and "" if whatever is being said no longer matters. My cards are
 * never in it, because others may hear it.
 */
export function dealerSays(
  before: GameState | null,
  after: GameState,
): string | null {
  if (after.me.seat < 0) return null;
  const was = myTurn(before);
  const is = myTurn(after);
  if (is) {
    const isNew = is.hand !== was?.hand || is.turn !== was.turn;
    return isNew ? sayTurn(after) : null;
  }
  const isNews =
    isOver(after) &&
    before !== null &&
    (!isOver(before) || before.hand?.number !== after.hand?.number);
  if (isNews) return sayResult(after);
  return was ? "" : null;
}
