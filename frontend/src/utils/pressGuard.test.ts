import { describe, expect, it } from "vitest";
import { PressGuard } from "./pressGuard";

describe("a press on buttons that have just changed", () => {
  it("is not meant for them, for as long as a double press takes", () => {
    const guard = new PressGuard();
    guard.show(["Min", "All in"], 0);
    expect(guard.accepts(1000)).toBe(true);
    expect(guard.show(["No, go back", "Yes"], 1000)).toBe(true);
    expect(guard.accepts(1001)).toBe(false);
    expect(guard.accepts(1180)).toBe(false);
    expect(guard.accepts(1399)).toBe(false);
    expect(guard.accepts(1400)).toBe(true);
  });

  it("counts from the first time they are shown, too", () => {
    const guard = new PressGuard();
    expect(guard.accepts(0)).toBe(false);
    expect(guard.show(["Fold"], 500)).toBe(true);
    expect(guard.accepts(700)).toBe(false);
  });

  it("is fine while they stay the same, whatever the clock or the amounts do", () => {
    const guard = new PressGuard();
    guard.show(["Fold", "Call 10"], 0);
    expect(guard.show(["Fold", "Call 10"], 600)).toBe(false);
    expect(guard.show(["Fold", "Call 1,250"], 700)).toBe(false);
    expect(guard.accepts(701)).toBe(true);
  });

  it("is held back when the same words belong to another turn or person", () => {
    const guard = new PressGuard();
    guard.show(["Check"], 0, "hand 3, turn 4");
    expect(guard.show(["Check"], 600, "hand 3, turn 6")).toBe(true);
    expect(guard.accepts(700)).toBe(false);
  });
});
