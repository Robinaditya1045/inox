import type { MoveOptions } from "../../types/game";

const grouped = new Intl.NumberFormat("en-US");

export const chips = (n: number): string => grouped.format(n);

/** Won or lost, with the sign always there. */
export const signed = (n: number): string =>
  n === 0 ? "0" : `${n > 0 ? "+" : "−"}${chips(Math.abs(n))}`;

/** An amount as people type it: 1500, 1,500, 1 500 or 1.5k. Null if it isn't one. */
export function readAmount(text: string): number | null {
  const match = /^(\d{1,3}(?:[ ,]\d{3})+|\d+)(?:\.(\d{1,3}))?(k?)$/i.exec(
    text.trim(),
  );
  if (!match) return null;
  const [, whole, decimals = "", thousands] = match;
  // There are no half chips.
  if (decimals && !thousands) return null;
  const digits = whole.replace(/[ ,]/g, "");
  return Number(thousands ? digits + decimals.padEnd(3, "0") : digits);
}

/** Bets worth one press, smallest first. Each amount is there once. */
export function raiseOptions(o: MoveOptions): { label: string; to: number }[] {
  if (o.max === 0) return [];
  const offers = [
    { label: "Min", to: o.min },
    { label: "½ pot", to: o.half },
    { label: "Pot", to: o.pot },
    { label: "3×", to: o.triple },
  ].filter(
    ({ to }, i, all) =>
      to >= o.min && to < o.max && all.findIndex((a) => a.to === to) === i,
  );
  offers.sort((a, b) => a.to - b.to);
  return [...offers, { label: "All in", to: o.max }];
}

export const clampRaise = (to: number, o: MoveOptions): number =>
  Math.min(Math.max(to, o.min), o.max);

/** What is wrong with a bet, or null. The bet on the table decides what it is called. */
export function raiseProblem(
  to: number | null,
  o: MoveOptions,
  onTable: number,
): string | null {
  if (to === null) return "Type a number of chips.";
  if (to > o.max) return `You have ${chips(o.max)} in all.`;
  if (to >= o.min) return null;
  return onTable > 0
    ? `The minimum raise is to ${chips(o.min)}.`
    : `The minimum bet is ${chips(o.min)}.`;
}

/** How far the slider moves at a time: small blinds, so that it stops at round bets. */
export function raiseStep(o: MoveOptions, small: number): number {
  const range = o.max - o.min;
  for (let size = small; ; size *= 10) {
    for (const step of [size, size * 2, size * 5]) {
      if (range / step <= 300) return step;
    }
  }
}
