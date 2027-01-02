import { describe, expect, it } from "vitest";
import {
  commandLabel,
  isMove,
  mayContinue,
  otherAmounts,
  parseAmount,
  parseCommand,
  type SpokenCommand,
} from "./commands";
import { wordsToNumber } from "./numbers";

describe("wordsToNumber", () => {
  it.each([
    ["forty", 40],
    ["hundred", 100],
    ["two hundred", 200],
    ["two hundred and fifty", 250],
    ["two fifty", 250],
    ["one twenty five", 125],
    ["fifteen hundred", 1500],
    ["one thousand two hundred", 1200],
    ["one point five k", 1500],
    ["two k", 2000],
    ["twenty five hundred", 2500],
    ["nineteen", 19],
    ["a hundred", 100],
    ["a hundred and fifty", 150],
    ["a thousand", 1000],
    ["a thousand two hundred", 1200],
    ["thousand", 1000],
    ["fold", null],
    ["", null],
  ])("reads “%s” as %s", (said, value) => {
    expect(wordsToNumber(said.split(" ").filter(Boolean))).toBe(value);
  });
});

it.each([
  "two three",
  "two hundred and",
  "one point",
  "fifty thousand k",
  "a",
  "a fifty",
  "and ten",
])("doesn't add up “%s”, which isn't a number", (said) => {
  expect(wordsToNumber(said.split(" "))).toBeNull();
});

describe("parseCommand", () => {
  it.each<[string, SpokenCommand]>([
    ["fold", { kind: "fold" }],
    ["i'm out", { kind: "fold" }],
    ["checking", { kind: "check" }],
    ["call it", { kind: "call" }],
    ["i'll call", { kind: "call" }],
    ["shove", { kind: "all-in" }],
    ["min raise", { kind: "min-raise" }],
    ["wait", { kind: "cancel" }],
    ["raise", { kind: "raise-how-much" }],
    ["bet forty", { kind: "bet", amount: 40 }],
    ["raise two hundred", { kind: "raise-to", amount: 200 }],
    ["make it four hundred", { kind: "raise-to", amount: 400 }],
    ["raise it to two hundred", { kind: "raise-to", amount: 200 }],
    ["raise by one hundred", { kind: "raise-by", amount: 100 }],
    ["raise to a hundred", { kind: "raise-to", amount: 100 }],
    ["bet a hundred", { kind: "bet", amount: 100 }],
    ["raise fifty more", { kind: "raise-by", amount: 50 }],
    ["raise half pot", { kind: "pot", share: 0.5 }],
    ["bet pot", { kind: "pot", share: 1 }],
    ["three x", { kind: "triple" }],
    ["raise three x", { kind: "triple" }],
    ["show them", { kind: "show" }],
    ["muck", { kind: "muck" }],
    ["deal me out", { kind: "sit-out" }],
    ["sit out", { kind: "sit-out" }],
    ["deal me in", { kind: "sit-in" }],
    ["i'm back", { kind: "sit-in" }],
    ["what's the pot", { kind: "ask-pot" }],
    ["how much to call", { kind: "ask-call" }],
    ["yeah", { kind: "yes" }],
  ])("understands “%s”", (said, command) => {
    expect(parseCommand(said)).toEqual(command);
  });

  it.each<[string, SpokenCommand]>([
    ["in all in", { kind: "all-in" }],
    ["raise to hundred", { kind: "raise-to", amount: 200 }],
    ["raise to to hundred", { kind: "raise-to", amount: 200 }],
    ["raise to hundred and fifty", { kind: "raise-to", amount: 250 }],
    ["raise it to hundred", { kind: "raise-to", amount: 200 }],
    ["bet to hundred", { kind: "bet", amount: 200 }],
    // Nobody bets "to" fifty.
    ["bet to fifty", { kind: "bet", amount: 250 }],
    ["make it to fifty", { kind: "raise-to", amount: 250 }],
    ["make it to two hundred", { kind: "raise-to", amount: 200 }],
    ["raise by to fifty", { kind: "raise-by", amount: 250 }],
  ])("undoes the engine's mishearing “%s”", (heard, command) => {
    expect(parseCommand(heard)).toEqual(command);
  });

  it.each([
    "call [unk]",
    "eighteen [unk] fold",
    "to fold",
    "all k",
    "two hundred",
    "raise to",
    "",
  ])("takes no command from “%s”", (heard) => {
    expect(parseCommand(heard)).toBeNull();
  });
});

it("labels commands the way the table shows them", () => {
  expect(commandLabel({ kind: "raise-to", amount: 1500 })).toBe(
    "Raise to 1,500",
  );
  expect(commandLabel({ kind: "raise-by", amount: 100 })).toBe("Raise by 100");
  expect(commandLabel({ kind: "pot", share: 0.5 })).toBe("Half pot");
  expect(commandLabel({ kind: "all-in" })).toBe("All in");
  expect(commandLabel({ kind: "raise-how-much" })).toBe("Raise, no amount");
});

it("knows which commands more words could change", () => {
  expect(mayContinue({ kind: "raise-to", amount: 200 })).toBe(true);
  expect(mayContinue({ kind: "raise-how-much" })).toBe(true);
  expect(mayContinue({ kind: "call" })).toBe(false);
});

it.each(["fold", "call", "all in", "raise to eighty", "half pot", "raise"])(
  "takes “%s” as a move",
  (said) => expect(isMove(parseCommand(said)!)).toBe(true),
);

it.each(["confirm", "cancel", "no", "wait", "yes", "show", "sit out"])(
  "takes “%s” as something other than a move",
  (said) => expect(isMove(parseCommand(said)!)).toBe(false),
);

describe("parseAmount", () => {
  it.each([
    ["two fifty", 250],
    ["two hundred", 200],
    ["hundred", 100],
    // "To" comes back as "two" where only an amount is expected.
    ["two two fifty", 250],
    ["two two hundred", 200],
  ])("reads the answer “%s” as %s", (said, amount) => {
    expect(parseAmount(said)).toEqual({ amount, isWhole: true });
  });

  it("says when there was something else before it, as in “raise to two fifty”", () => {
    expect(parseAmount("[unk] two fifty")).toEqual({
      amount: 250,
      isWhole: false,
    });
  });

  it.each(["call", "two hundred [unk]", "[unk] [unk] fifty", "[unk]", ""])(
    "finds no amount in “%s”",
    (said) => expect(parseAmount(said)).toBeNull(),
  );
});

describe("otherAmounts", () => {
  /** "raise to:0.2 fifty", with seconds where they matter */
  const others = (said: string) =>
    otherAmounts(
      said.split(" ").map((part) => {
        const [word, seconds = "0.3"] = part.split(":");
        return { word, confidence: 1, seconds: Number(seconds) };
      }),
    );

  it("knows that “two fifty” is written “to fifty”, and that “two” lasts longer", () => {
    expect(others("raise to:0.18 fifty")).toContainEqual({
      amount: 250,
      likely: true,
    });
    expect(others("raise to:0.12 fifty")).toContainEqual({
      amount: 250,
      likely: false,
    });
  });

  it("knows that “a hundred” can come back as a very short “two hundred”", () => {
    expect(others("bet two:0.12 hundred")).toEqual([
      { amount: 100, likely: true },
    ]);
    expect(others("bet two:0.21 hundred")).toEqual([]);
    expect(others("raise to:0.15 hundred")).toEqual([
      { amount: 100, likely: true },
    ]);
  });

  it("knows that “fifteen” can come back as “fifty”, but not inside a bigger number", () => {
    expect(others("bet fifty")).toEqual([{ amount: 15, likely: true }]);
    expect(others("fifty")).toEqual([{ amount: 15, likely: true }]);
    expect(others("bet one fifty")).toEqual([]);
    expect(others("bet fifteen")).toEqual([]);
    expect(others("bet twenty")).toEqual([]); // nobody hears twelve
  });

  it("has nothing to add to what has no amount", () => {
    expect(others("call")).toEqual([]);
    expect(others("raise three x")).toEqual([]);
  });
});
