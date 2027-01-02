import { expect, it } from "vitest";
import { SURE } from "../speech/listenerCore";
import type { TimedUtterance } from "../speech/moveListener";
import { heardIn } from "./heard";

const said = (
  text: string,
  more: Partial<TimedUtterance> = {},
): TimedUtterance => ({
  text,
  words: [],
  confidence: 1,
  spokeFromMs: 1000,
  spokeUntilMs: 1400,
  tooLong: false,
  delayMs: 300,
  beganAt: 0,
  ...more,
});

it("finds the command in what was said", () => {
  expect(heardIn(said("raise to eighty", { confidence: 0.97 }))).toEqual({
    command: { kind: "raise-to", amount: 80 },
    confidence: 0.97,
    spokeFromMs: 1000,
    spokeUntilMs: 1400,
    delayMs: 300,
  });
});

it("finds nothing in talk, or in a whole speech", () => {
  expect(heardIn(said("[unk] fold"))).toBeNull();
  expect(heardIn(said("fold", { tooLong: true }))).toBeNull();
});

it("asks about “raise to hundred”, which can be 100 or 200, however sure the engine is", () => {
  expect(heardIn(said("raise to hundred"))!.confidence).toBeLessThan(SURE);
});
