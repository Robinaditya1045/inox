import { expect, it } from "vitest";
import { pauseCause } from "./pauseCause";

const fine = {
  isVisible: true,
  connectionState: "connected",
  isMuted: false,
  hasSound: true,
} as const;

it("doesn't pause while everything works", () => {
  expect(pauseCause(fine)).toBeNull();
});

it.each([
  [{ isVisible: false }, "hidden"],
  [{ connectionState: "connecting" }, "connecting"],
  [{ connectionState: "failed" }, "failed"],
  [{ connectionState: "disconnected" }, "left"],
  [{ isMuted: true }, "muted"],
  [{ hasSound: false }, "silent"],
] as const)("pauses for %o", (change, cause) => {
  expect(pauseCause({ ...fine, ...change })).toBe(cause);
});

it("names what has to be fixed first: outside the call there is no sound either", () => {
  const nothing = {
    ...fine,
    connectionState: "disconnected",
    hasSound: false,
  } as const;
  expect(pauseCause(nothing)).toBe("left");
});
