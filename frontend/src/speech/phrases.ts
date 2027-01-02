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

/**
 * What the engine is told to expect on a player's turn. It works out how likely
 * each word is from this list, so the repeats are weights. They were set by trying
 * computer voices on commands and ordinary sentences. "[unk]" stands for everything
 * else people say.
 *
 * There are no bare numbers: each one would compete with "call", which is short
 * and the easiest command to mishear.
 */
export function turnPhrases(): string[] {
  const times = (n: number, phrases: string[]) =>
    phrases.flatMap((p) => Array<string>(n).fill(p));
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
    ]),
    ...times(150, ["[unk]"]),
    ...times(100, ["[unk] [unk]"]),
  ];
}
