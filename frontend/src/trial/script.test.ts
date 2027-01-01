import { expect, it } from "vitest";
import { PROMPTS, talkLength } from "./script";

it.each([
  [null, 600],
  ["", 600],
  ["soon", 600],
  ["90", 90],
  ["45.4", 45],
  ["5", 30],
  ["86400", 1200],
])("takes ?talk=%s as %i seconds", (param, seconds) => {
  expect(talkLength(param)).toBe(seconds);
});

it("has amounts that are easily taken for others", () => {
  expect(PROMPTS).toEqual(
    expect.arrayContaining(["Raise to fifteen", "Bet a hundred"]),
  );
});
