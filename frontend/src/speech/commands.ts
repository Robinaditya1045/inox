import { wordsToNumber } from "./numbers";

/** Something a player can say on their turn. */
export type SpokenCommand =
  | {
      kind:
        | "fold"
        | "check"
        | "call"
        | "all-in"
        | "min-raise"
        | "confirm"
        | "cancel"
        | "raise-how-much";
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
  [{ kind: "confirm" }, ["confirm"]],
  [{ kind: "cancel" }, ["cancel", "wait", "no"]],
  [{ kind: "raise-how-much" }, ["raise"]],
  [{ kind: "pot", share: 0.5 }, ["half pot", "bet half pot", "raise half pot"]],
  [{ kind: "pot", share: 1 }, ["raise pot", "bet pot"]],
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
  [/^make it (.+)$/, "raise-to"],
  [/^bet (.+)$/, "bet"],
];

/** "to" and "two" sound the same, and nobody says "raise to hundred". */
function untangleTwo(text: string): string {
  return text
    .replace(/\bto to\b/g, "to two")
    .replace(/\bto hundred\b/g, "two hundred");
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

export function sameCommand(a: SpokenCommand, b: SpokenCommand): boolean {
  if (a.kind !== b.kind) return false;
  if ("amount" in a && "amount" in b) return a.amount === b.amount;
  if ("share" in a && "share" in b) return a.share === b.share;
  return true;
}

/**
 * False for "confirm" and "cancel". They only answer a question the game has just
 * asked, so a "no" in conversation does nothing.
 */
export function isMove(command: SpokenCommand): boolean {
  return command.kind !== "confirm" && command.kind !== "cancel";
}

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
