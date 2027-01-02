import { TEENS, TENS, UNITS } from "./numbers";

/** The other way of saying one hundred and one thousand. */
const ROUND = ["a hundred", "a thousand"];

/** Enough numbers to teach it which number words follow which, not every number. */
function amounts(): string[] {
  return [
    ...ROUND,
    ...TENS.map((t) => `a hundred and ${t}`),
    ...TEENS,
    ...TENS,
    ...UNITS.map((u) => `${u} hundred`),
    ...TEENS.slice(1).map((t) => `${t} hundred`),
    ...UNITS.map((u) => `${u} thousand`),
    ...UNITS.flatMap((u) =>
      TENS.flatMap((t) => [
        `${u} ${t}`,
        `${u} hundred and ${t}`,
        `${u} hundred ${t}`,
      ]),
    ),
    ...TENS.flatMap((t) => UNITS.map((u) => `${t} ${u}`)),
    ...UNITS.flatMap((u) => [
      `${u} point five k`,
      `${u} k`,
      `one thousand ${u} hundred`,
    ]),
  ];
}

const times = (n: number, phrases: string[]) =>
  phrases.flatMap((p) => Array<string>(n).fill(p));

/** Everything else people say. */
const OTHER_TALK = [...times(150, ["[unk]"]), ...times(100, ["[unk] [unk]"])];

/**
 * Talk that sounds like a command. Knowing these, the engine writes them down as they are,
 * and they do nothing. Without them "sure" came back as "check", and "raised" as "raise".
 */
const SOUNDALIKES = [
  ...["sure", "so", "what", "okay", "nice", "right", "cold"],
  ...["called", "folded", "checked", "raised"],
  ...["good call", "nice call", "your call", "i called", "he folded"],
];
const AFTER_HAND_TALK = ["so", "sure", "go", "oh", "show me", "much"];

/** Every phrase in these lists that does nothing. */
export const TALK = [...SOUNDALIKES, ...AFTER_HAND_TALK];

function moves(): string[] {
  const starts = [
    ...ROUND,
    ...UNITS.map((u) => `${u} hundred`),
    ...TEENS,
    ...TENS,
  ];
  return [
    ...amounts().map((n) => `raise to ${n}`),
    ...["raise by", "raise", "bet", "make it", "raise it to"].flatMap((lead) =>
      starts.map((n) => `${lead} ${n}`),
    ),
    ...["two hundred", "one hundred", "fifty", "forty"].map(
      (n) => `raise ${n} more`,
    ),
    ...times(90, ["call"]),
    ...times(60, ["fold", "check"]),
    ...times(25, [
      "i fold",
      "i'm out",
      "i check",
      "i call",
      "i'll call",
      "call it",
      "i'm calling",
      "calling",
      "folding",
      "checking",
    ]),
    ...times(20, [
      "all in",
      "i'm all in",
      "shove",
      "confirm",
      "cancel",
      "wait",
      "no",
      "min raise",
      "raise pot",
      "half pot",
      "bet half pot",
      "raise half pot",
      "bet pot",
      "raise",
      "three x",
      "raise three x",
    ]),
    ...OTHER_TALK,
  ];
}

/**
 * What the engine is told to expect on a player's turn. It works out how likely
 * each word is from this list, so the repeats are weights. They were set by trying
 * computer voices on commands and ordinary sentences. "[unk]" stands for everything
 * else people say.
 *
 * There are no bare numbers: each one would compete with "call", which is short
 * and the easiest command to mishear. Other things said at the table are left out for
 * the same reason: with "what's the pot" in it, "bet" was written as "the".
 */
export const turnPhrases = (): string[] => [
  ...moves(),
  ...times(12, SOUNDALIKES),
];

/** While the table waits for a yes or a no, which can also be another move. */
export const questionPhrases = (): string[] => [
  ...turnPhrases(),
  ...times(40, ["yes", "yeah"]),
];

/**
 * After "Raise to how much?". The word "to" is left out, because with it "two fifty" is
 * always written "to fifty".
 */
export const amountPhrases = (): string[] => [
  ...times(3, [
    ...ROUND,
    ...TENS,
    ...TEENS,
    ...UNITS.flatMap((u) => [`${u} hundred`, `${u} thousand`]),
  ]),
  ...amounts(),
  ...times(30, [
    "cancel",
    "no",
    "wait",
    "half pot",
    "bet pot",
    "min raise",
    "three x",
    "all in",
    "fold",
    "check",
    "call",
  ]),
  ...OTHER_TALK,
];

/** After a hand. Turning up cards by mistake gives something away, so "so" is in it too. */
export const afterHandPhrases = (): string[] => [
  ...times(60, ["show", "muck"]),
  ...times(25, ["show them", "cancel", "no", "wait", ...AFTER_HAND_TALK]),
  ...OTHER_TALK,
];

/** While the talk key is held, when nothing is said to friends. */
export const talkKeyPhrases = (): string[] => [
  ...moves(),
  ...times(40, ["show", "muck"]),
  ...times(20, [
    "show them",
    "deal me out",
    "deal me in",
    "sit out",
    "i'm back",
    "what's the pot",
    "how much is the pot",
    "how much to call",
    "how much is it",
  ]),
];
