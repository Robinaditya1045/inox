// What a player's words mean at the table right now. Nothing here acts on them.
import {
  otherAmounts,
  parseAmount,
  parseCommand,
  type SpokenCommand,
} from "../../speech/commands";
import type { Utterance } from "../../speech/listenerCore";
import { amountPhrases, questionPhrases, TALK } from "../../speech/phrases";
import type { GameAction, GameState } from "../../types/game";
import { chips, raiseProblem } from "./amounts";
import { myTurn, type Turn } from "./moves";

/** What the table listens for. */
export type Situation =
  /** My turn */
  | "turn"
  /** A question to me is open: a yes, a no, or another move */
  | "question"
  /** "Raise to how much?" is open */
  | "amount"
  /** I may show my cards */
  | "after"
  /** The talk key is held, outside my turn */
  | "key"
  /** People talk */
  | "talk";

export interface Moment {
  state: GameState;
  situation: Situation;
  /** How sure the engine has to be of this player's words, 0 to 1 */
  sure: number;
  /** The open question is only whether I was heard right, so a plain "yes" will do */
  takesYes: boolean;
}

export type Meant =
  /** Unclear: to be asked about first */
  | { do: "move"; action: GameAction; unclear: boolean }
  /** Ask for the amount of a raise */
  | { do: "amount" }
  | { do: "yes" | "no" | "show" | "muck" | "nothing" }
  | { do: "sit"; out: boolean }
  /** An answer, or why it can't be done. `aloud` if the dealer says it differently. */
  | { do: "tell"; text: string; aloud?: string };

type Heard = Pick<Utterance, "text" | "words" | "confidence" | "tooLong">;

const NOTHING: Meant = { do: "nothing" };
const tell = (text: string): Meant => ({ do: "tell", text });

// Said aloud, "confirm" could come back through the microphone and be the answer.
const NEEDS_CONFIRM: Meant = {
  do: "tell",
  text: "Say “confirm” to do it.",
  aloud: "Are you sure? Then say the word on your screen.",
};

/** Enough for a "no". Taking back something they meant costs little, the reverse a lot. */
const SURE_OF_NO = 0.5;

export function meaning(said: Heard, moment: Moment): Meant {
  const { situation, state, sure } = moment;
  if (said.tooLong || situation === "talk") return NOTHING;
  const isSure = said.confidence >= sure;
  const turn = myTurn(state);

  const number = situation === "amount" ? parseAmount(said.text) : null;
  if (number && turn) {
    const command = { kind: "raise-to", amount: number.amount } as const;
    return play(command, turn, state, said, isSure && number.isWhole);
  }

  const command = parseCommand(said.text);
  if (!command) return NOTHING;
  if (command.kind === "cancel") {
    return said.confidence >= SURE_OF_NO ? { do: "no" } : NOTHING;
  }
  // Only a move can be asked about, and that is for play() to do.
  const ifSure = (meant: Meant) => (isSure ? meant : NOTHING);
  const isKey = situation === "key";
  switch (command.kind) {
    case "confirm":
      return situation === "question" ? ifSure({ do: "yes" }) : NOTHING;
    case "yes":
      if (situation !== "question") return NOTHING;
      return ifSure(moment.takesYes ? { do: "yes" } : NEEDS_CONFIRM);
    case "show":
    case "muck":
      if (situation !== "after" && !isKey) return NOTHING;
      return ifSure(
        state.me.can_show
          ? { do: command.kind }
          : tell("There’s nothing to show now."),
      );
    case "sit-out":
    case "sit-in":
      return isKey ? ifSure(sit(command.kind === "sit-out", state)) : NOTHING;
    case "ask-pot":
      return isKey ? ifSure(tell(sayPot(state))) : NOTHING;
    case "ask-call":
      return isKey ? ifSure(tell(sayToCall(state))) : NOTHING;
    default:
      if (turn) return play(command, turn, state, said, isSure);
      return isKey ? ifSure(tell("It isn’t your turn.")) : NOTHING;
  }
}

function play(
  command: SpokenCommand,
  turn: Turn,
  state: GameState,
  said: Heard,
  isSure: boolean,
): Meant {
  const { options, player } = turn;
  const onTable = state.hand?.bet ?? 0;
  const move = (action: GameAction, unclear = !isSure): Meant => ({
    do: "move",
    action,
    unclear,
  });
  /** Explaining what nobody said would only confuse. */
  const explain = (text: string) => (isSure ? tell(text) : NOTHING);

  switch (command.kind) {
    case "fold":
      return move({ kind: "fold" });
    case "check":
      return options.check
        ? move({ kind: "check" })
        : explain(`There’s ${chips(options.call)} to call.`);
    case "call":
      return options.check
        ? explain("There’s nothing to call. You can check.")
        : move({ kind: "call" });
    case "all-in":
      // Against a bigger bet it is a call, which is always allowed.
      if (options.max > 0 || options.call >= player.stack) {
        return move({ kind: "all-in" });
      }
  }
  if (options.max === 0)
    return explain("You can’t raise now, only call or fold.");

  const raiseTo = (to: number, unclear?: boolean) =>
    to >= options.max
      ? move({ kind: "all-in" }, unclear)
      : move({ kind: onTable > 0 ? "raise" : "bet", to }, unclear);
  switch (command.kind) {
    case "raise-how-much":
      return isSure ? { do: "amount" } : NOTHING;
    case "min-raise":
      return raiseTo(options.min);
    case "triple":
      return options.triple > 0
        ? raiseTo(options.triple)
        : explain("There’s no bet to triple yet.");
    case "pot":
      return raiseTo(command.share === 1 ? options.pot : options.half);
    case "bet":
    case "raise-to":
    case "raise-by":
      break;
    default:
      return NOTHING;
  }

  const inAll = (n: number) => (command.kind === "raise-by" ? onTable + n : n);
  const to = inAll(command.amount);
  const small = state.hand?.stakes.small ?? 1;
  // People bet whole small blinds, so anything else is no other reading.
  const others = otherAmounts(said.words)
    .map(({ amount, likely }) => ({ to: inAll(amount), likely }))
    .filter((other) => other.to >= options.min && other.to <= options.max)
    .filter((other) => other.to % small === 0)
    .sort((a, b) => Number(b.likely) - Number(a.likely));
  if (others.length > 0 && (to < options.min || to > options.max)) {
    return raiseTo(others[0].to, true);
  }
  if (to < options.min) {
    return explain(raiseProblem(to, options, onTable) ?? "");
  }
  const isDoubtful = others.some(
    (other) => other.likely || other.to <= options.pot,
  );
  return raiseTo(to, !isSure || isDoubtful);
}

function sit(out: boolean, state: GameState): Meant {
  const seat = state.seats[state.me.seat];
  if (!seat) return tell("You don’t have a seat.");
  if (seat.out === out) {
    return tell(out ? "You’re sitting out already." : "You’re in already.");
  }
  return { do: "sit", out };
}

const NO_HAND = "There’s no hand right now.";

function sayPot({ hand }: GameState): string {
  if (!hand) return NO_HAND;
  const total = hand.pots.reduce((sum, pot) => sum + pot.amount, 0);
  return `The pot is ${chips(total)}.`;
}

function sayToCall(state: GameState): string {
  const { hand, me } = state;
  if (!hand || hand.stage !== "betting") return NO_HAND;
  const player = hand.players.find((p) => p.seat === me.seat);
  if (!player || player.folded) return "You’re not in this hand.";
  if (me.options?.check) return "There’s nothing to call. You can check.";
  if (me.options) return `It’s ${chips(me.options.call)} to call.`;
  // Others can still raise before it is my turn.
  const owed = Math.min(hand.bet - player.bet, player.stack);
  return owed > 0
    ? `It’s ${chips(owed)} to call so far.`
    : "There’s nothing to call so far.";
}

/** Whether somebody may be in the middle of a command, going by what there is of it. */
export function isUnfinishedCommand(partial: string): boolean {
  const said = partial.trim();
  if (!said || said.includes("[unk]")) return false;
  return (
    parseCommand(said) !== null ||
    parseAmount(said) !== null ||
    [...questionPhrases(), ...amountPhrases()].some(
      (phrase) => phrase.startsWith(`${said} `) && !TALK.includes(phrase),
    )
  );
}

/** For "Heard “…”": what the engine wrote, with dots for words it doesn't know. */
export const heardText = (text: string): string =>
  text.trim().replace(/\[unk\](?: \[unk\])*/g, "…");
