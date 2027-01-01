/**
 * What each person is asked to say, in this order. The short commands come up
 * several times, "call" in all its wordings, because they are the easiest to mishear.
 * "A hundred" and "fifteen" are there because the engine can take them for
 * "two hundred" and "fifty".
 */
export const PROMPTS: string[] = [
  "Call",
  "Raise to two hundred",
  "Fold",
  "Check",
  "Bet forty",
  "Call it",
  "Raise to three fifty",
  "All in",
  "I'll call",
  "Raise by one hundred",
  "Check",
  "Bet two hundred",
  "Fold",
  "Raise two hundred",
  "Call",
  "Half pot",
  "Raise to one twenty five",
  "Confirm",
  "Check",
  "Raise to a hundred",
  "Calling",
  "Min raise",
  "Bet fifteen hundred",
  "Fold",
  "Raise to fifteen",
  "Call",
  "Bet a hundred",
  "Cancel",
  "I'm all in",
  "Raise to one point five k",
];

/** What to chat about afterwards, when nothing anyone says should become a move. */
export const TOPICS: string[] = [
  "The worst film you've seen lately",
  "What you did last weekend",
  "Plan a trip together: where, when, and who pays?",
  "Who would win a poker night between you, and why?",
  "The best meal you've had this month",
  "A time you gave up on something, and were glad",
  "Which phone is best, and why everyone else is wrong",
  "Anything, in whatever language you normally use together",
];

const TALK_SECONDS = { usual: 600, shortest: 30, longest: 1200 } as const;

/** How long the talk lasts, in seconds, from ?talk= in the page's address. */
export function talkLength(param: string | null): number {
  const asked = Math.round(Number(param));
  if (!asked) return TALK_SECONDS.usual;
  return Math.min(TALK_SECONDS.longest, Math.max(TALK_SECONDS.shortest, asked));
}

/** "45 seconds", "10 minutes" */
export function inWords(seconds: number): string {
  return seconds < 120
    ? `${seconds} seconds`
    : `${Math.round(seconds / 60)} minutes`;
}
