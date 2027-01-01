import { describe, expect, it } from "vitest";
import {
  commandLabel,
  isMove,
  mayContinue,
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

it.each(["confirm", "cancel", "no", "wait"])(
  "takes “%s” as an answer, which does nothing until the game asks",
  (said) => expect(isMove(parseCommand(said)!)).toBe(false),
);
