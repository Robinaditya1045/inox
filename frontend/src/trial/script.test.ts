import { expect, it } from "vitest";
import { talkLength } from "./script";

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
