import { describe, expect, it } from "vitest";
import type { MoveOptions } from "../../types/game";
import {
  chips,
  clampRaise,
  raiseOptions,
  raiseProblem,
  raiseStep,
  readAmount,
  signed,
} from "./amounts";

const options = (o: Partial<MoveOptions>): MoveOptions => ({
  check: false,
  call: 0,
  min: 0,
  max: 0,
  half: 0,
  pot: 0,
  triple: 0,
  ...o,
});

describe("chips", () => {
  it("are grouped in thousands", () => {
    expect(chips(0)).toBe("0");
    expect(chips(980)).toBe("980");
    expect(chips(1480)).toBe("1,480");
    expect(chips(4_500_000)).toBe("4,500,000");
  });

  it("won and lost have a sign", () => {
    expect(signed(240)).toBe("+240");
    expect(signed(-1000)).toBe("−1,000");
    expect(signed(0)).toBe("0");
  });
});

describe("an amount somebody types", () => {
  it.each([
    ["200", 200],
    [" 1500 ", 1500],
    ["1,500", 1500],
    ["1 500", 1500],
    ["1.5k", 1500],
    ["2K", 2000],
    ["1,000,000", 1_000_000],
  ])("%j is %d", (text, n) => expect(readAmount(text)).toBe(n));

  it.each(["", "abc", "-5", "1.5", "12,34", "1e3", "5kk", "0x10", "1.2345k"])(
    "%j isn't one",
    (text) => expect(readAmount(text)).toBeNull(),
  );
});

describe("raising", () => {
  const usual = options({
    call: 40,
    min: 80,
    max: 1480,
    half: 120,
    pot: 200,
    triple: 120,
  });

  it("offers each amount once, smallest first", () => {
    expect(raiseOptions(usual)).toEqual([
      { label: "Min", to: 80 },
      { label: "½ pot", to: 120 },
      { label: "Pot", to: 200 },
      { label: "All in", to: 1480 },
    ]);
  });

  it("leaves out what is too small or too big", () => {
    expect(
      raiseOptions(
        options({ min: 80, max: 150, half: 60, pot: 200, triple: 120 }),
      ),
    ).toEqual([
      { label: "Min", to: 80 },
      { label: "3×", to: 120 },
      { label: "All in", to: 150 },
    ]);
  });

  it("is only all in for somebody with less than the minimum", () => {
    expect(raiseOptions(options({ min: 60, max: 60, pot: 200 }))).toEqual([
      { label: "All in", to: 60 },
    ]);
  });

  it("isn't offered when it isn't allowed", () => {
    expect(raiseOptions(options({ call: 40 }))).toEqual([]);
  });

  it("stays within the limits", () => {
    expect(clampRaise(10, usual)).toBe(80);
    expect(clampRaise(81, usual)).toBe(81);
    expect(clampRaise(5000, usual)).toBe(1480);
  });

  it("says what is wrong with an amount", () => {
    expect(raiseProblem(200, usual, 40)).toBeNull();
    expect(raiseProblem(80, usual, 40)).toBeNull();
    expect(raiseProblem(1480, usual, 40)).toBeNull();
    expect(raiseProblem(79, usual, 40)).toBe("The minimum raise is to 80.");
    expect(raiseProblem(1481, usual, 40)).toBe("You have 1,480 in all.");
    expect(raiseProblem(null, usual, 40)).toBe("Type a number of chips.");
    // Without a bet to raise, it is a bet.
    expect(
      raiseProblem(5, options({ check: true, min: 10, max: 900 }), 0),
    ).toBe("The minimum bet is 10.");
  });

  it("moves by a small blind, and by more when there is far to go", () => {
    expect(raiseStep(usual, 5)).toBe(5);
    expect(raiseStep(options({ min: 20, max: 100_000 }), 5)).toBe(500);
    expect(raiseStep(options({ min: 60, max: 60 }), 5)).toBe(5);
  });
});
