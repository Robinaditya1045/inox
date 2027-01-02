import type { SpokenWord } from "./engine";
import { TEENS, TENS, wordsToNumber } from "./numbers";

/** Something a player can say at the table. */
export type SpokenCommand =
  | {
      kind:
        | "fold"
        | "check"
        | "call"
        | "all-in"
        | "min-raise"
        | "triple"
        | "raise-how-much"
        // An answer to the table
        | "confirm"
        | "cancel"
        | "yes"
        // After a hand
        | "show"
        | "muck"
        // Skipping hands
        | "sit-out"
        | "sit-in"
        // Questions to the dealer
        | "ask-pot"
        | "ask-call";
    }
  | { kind: "bet" | "raise-to" | "raise-by"; amount: number }
  | { kind: "pot"; share: 0.5 | 1 };

/** Every wording without an amount. */
const WORDINGS: [SpokenCommand, string[]][] = [
  [{ kind: "fold" }, ["fold", "i fold", "folding", "i'm out"]],
  [{ kind: "check" }, ["check", "i check", "checking"]],
  [
    { kind: "call" },
    ["call", "i call", "i'll call", "call it", "calling", "i'm calling"],
  ],
  // The engine writes "I'm all in" as "in all in".
  [{ kind: "all-in" }, ["all in", "i'm all in", "in all in", "shove"]],
  [{ kind: "min-raise" }, ["min raise"]],
  [{ kind: "triple" }, ["three x", "raise three x"]],
  [{ kind: "confirm" }, ["confirm"]],
  [{ kind: "cancel" }, ["cancel", "wait", "no"]],
  [{ kind: "raise-how-much" }, ["raise"]],
  [{ kind: "pot", share: 0.5 }, ["half pot", "bet half pot", "raise half pot"]],
  [{ kind: "pot", share: 1 }, ["raise pot", "bet pot"]],
  [{ kind: "yes" }, ["yes", "yeah"]],
  [{ kind: "show" }, ["show", "show them"]],
  [{ kind: "muck" }, ["muck"]],
  [{ kind: "sit-out" }, ["sit out", "deal me out"]],
  [{ kind: "sit-in" }, ["i'm back", "deal me in"]],
  [{ kind: "ask-pot" }, ["what's the pot", "how much is the pot"]],
  [{ kind: "ask-call" }, ["how much to call", "how much is it"]],
];

const FIXED = new Map(
  WORDINGS.flatMap(([command, wordings]) =>
    wordings.map((wording) => [wording, command] as const),
  ),
);

/** Wordings with an amount in them, most specific first. */
const WITH_AMOUNT: [RegExp, "bet" | "raise-to" | "raise-by"][] = [
  [/^raise by (.+)$/, "raise-by"],
  [/^raise (.+) more$/, "raise-by"],
  [/^raise (?:it )?(?:to )?(.+)$/, "raise-to"],
  [/^make it (?:to )?(.+)$/, "raise-to"],
  [/^bet (.+)$/, "bet"],
];

const TWO_AFTER_BET = new RegExp(
  `^(bet|make it|raise by) to (?=${[...TEENS, ...TENS].join("|")})`,
);

/**
 * "to" and "two" sound the same. Nobody says "raise to hundred", "bet to fifty" or "make it
 * to fifty", so there it was "two".
 */
function untangleTwo(text: string): string {
  return text
    .replace(/\bto to\b/g, "to two")
    .replace(/\bto hundred\b/g, "two hundred")
    .replace(TWO_AFTER_BET, "$1 two ");
}

/**
 * "Raise to hundred" is what the engine writes for "raise two hundred", and for
 * somebody who leaves out the "a" in "raise to a hundred". Only they know which.
 */
export function isAmbiguous(text: string): boolean {
  return /\bto hundred\b/.test(text.replace(/\bto to\b/g, "to two"));
}

/**
 * The command in what the engine heard, or null. The whole text has to be a
 * command: with any other word around it, marked [unk] by the engine, it is talk.
 */
export function parseCommand(text: string): SpokenCommand | null {
  if (text.includes("[unk]")) return null;
  const said = untangleTwo(text.trim());

  const fixed = FIXED.get(said);
  if (fixed) return fixed;

  for (const [wording, kind] of WITH_AMOUNT) {
    const match = wording.exec(said);
    if (!match) continue;
    const amount = wordsToNumber(match[1].split(" "));
    return amount === null ? null : { kind, amount };
  }
  return null;
}

/**
 * The amount in an answer to "Raise to how much?", where "to" isn't expected and comes back
 * as "two". Not `isWhole` if something else was said before it, as in "make it two fifty".
 */
export function parseAmount(
  text: string,
): { amount: number; isWhole: boolean } | null {
  const said = text.trim().replace(/^\[unk\] /, "");
  const amount = wordsToNumber(said.replace(/^two (?=two\b)/, "").split(" "));
  return amount === null ? null : { amount, isWhole: said === text.trim() };
}

/** Another amount it may have been. */
export interface OtherAmount {
  amount: number;
  /** As likely as what the engine wrote, going by how it was said */
  likely: boolean;
}

// Measured with ten computer voices: 9 in 10 said "two" for this long, and 1 in 4 "to".
const LONG_TO_SECONDS = 0.175;
/** No "two" was this short, and every "a" that was written as one. */
const SHORT_TWO_SECONDS = 0.125;

function amountIn(text: string): number | null {
  const command = parseCommand(text);
  if (command) return "amount" in command ? command.amount : null;
  return parseAmount(text)?.amount ?? null;
}

/**
 * What else an amount may have been. The engine is sure of itself in all of these: "raise
 * two fifty" always comes back as "raise to fifty", "a hundred" now and then as "two
 * hundred", and "fifteen" as "fifty".
 */
export function otherAmounts(words: SpokenWord[]): OtherAmount[] {
  const said = words.map(({ word }) => word);
  const written = amountIn(said.join(" "));
  if (written === null) return [];

  const others = new Map<number, boolean>();
  const offer = (at: number, word: string, likely: boolean) => {
    const amount = amountIn(
      said.map((other, i) => (i === at ? word : other)).join(" "),
    );
    if (amount !== null && amount !== written) {
      others.set(amount, likely || others.get(amount) === true);
    }
  };
  words.forEach(({ word, seconds }, i) => {
    const next = said[i + 1];
    const isRound = next === "hundred" || next === "thousand";
    const ten = TENS.indexOf(word);
    if (word === "to" && isRound) {
      offer(i, "a", true);
    } else if (word === "to" && (TENS.includes(next) || TEENS.includes(next))) {
      offer(i, "two", seconds >= LONG_TO_SECONDS);
    } else if (word === "two" && isRound && seconds <= SHORT_TWO_SECONDS) {
      offer(i, "a", true);
    } else if (ten > 0 && written < 100) {
      offer(i, TEENS[ten + 2], true);
    }
  });
  return [...others].map(([amount, likely]) => ({ amount, likely }));
}

export function sameCommand(a: SpokenCommand, b: SpokenCommand): boolean {
  if (a.kind !== b.kind) return false;
  if ("amount" in a && "amount" in b) return a.amount === b.amount;
  if ("share" in a && "share" in b) return a.share === b.share;
  return true;
}

const MOVES: ReadonlySet<SpokenCommand["kind"]> = new Set([
  "fold",
  "check",
  "call",
  "all-in",
  "min-raise",
  "triple",
  "raise-how-much",
  "bet",
  "raise-to",
  "raise-by",
  "pot",
]);

/**
 * False for "confirm" and "cancel", for example. They only answer a question the game has
 * just asked, so a "no" in conversation does nothing.
 */
export const isMove = (command: SpokenCommand): boolean =>
  MOVES.has(command.kind);

/**
 * True when more words could still change it: "raise to two hundred" may go on
 * with "and fifty".
 */
export function mayContinue(command: SpokenCommand): boolean {
  return "amount" in command || command.kind === "raise-how-much";
}

const LABELS: Record<
  Exclude<SpokenCommand["kind"], "bet" | "raise-to" | "raise-by" | "pot">,
  string
> = {
  fold: "Fold",
  check: "Check",
  call: "Call",
  "all-in": "All in",
  "min-raise": "Min raise",
  confirm: "Confirm",
  cancel: "Cancel",
  "raise-how-much": "Raise, no amount",
  triple: "Three times the bet",
  yes: "Yes",
  show: "Show",
  muck: "Muck",
  "sit-out": "Sit out",
  "sit-in": "I’m back",
  "ask-pot": "What’s the pot?",
  "ask-call": "How much to call?",
};

/** The command as the table shows it: "Raise to 1,500". */
export function commandLabel(command: SpokenCommand): string {
  switch (command.kind) {
    case "bet":
      return `Bet ${command.amount.toLocaleString("en-US")}`;
    case "raise-to":
      return `Raise to ${command.amount.toLocaleString("en-US")}`;
    case "raise-by":
      return `Raise by ${command.amount.toLocaleString("en-US")}`;
    case "pot":
      return command.share === 1 ? "Pot" : "Half pot";
    default:
      return LABELS[command.kind];
  }
}
