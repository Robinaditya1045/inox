import { describe, expect, it } from "vitest";
import {
  SHEET,
  describeOffset,
  settle,
  sheetCell,
  shiftFor,
  sliceFor,
} from "./stripEngine";

describe("describeOffset", () => {
  it("counts whole seconds behind and ahead", () => {
    expect(describeOffset(-2.75)).toBe("3 sec behind");
    expect(describeOffset(4.25)).toBe("4 sec ahead");
  });

  it("says nothing about less than half a second", () => {
    expect(describeOffset(0)).toBe("");
    expect(describeOffset(-0.4)).toBe("");
  });
});

describe("shiftFor", () => {
  it("drops people who are behind and lifts people who are ahead", () => {
    expect(shiftFor(-2, 8)).toBe(16);
    expect(shiftFor(2, 8)).toBe(-16);
    expect(shiftFor(0, 8)).toBeCloseTo(0);
  });

  it("never moves a panel further than the space kept for it", () => {
    expect(shiftFor(-12, 8)).toBe(40);
    expect(shiftFor(12, 8)).toBe(-40);
  });
});

describe("settle", () => {
  const run = (offset: number, dt: number, seconds: number) => {
    let x = offset;
    let v = 0;
    let furthestPast = 0;
    const steps = Math.round(seconds / dt);
    for (let i = 0; i < steps; i++) {
      [x, v] = settle(x, v, dt);
      furthestPast = Math.max(furthestPast, -Math.sign(offset) * x);
    }
    return { x, furthestPast };
  };

  it("comes to rest at exactly zero", () => {
    expect(run(-5, 1 / 60, 3).x).toBe(0);
    expect(run(7, 1 / 60, 3).x).toBe(0);
  });

  it("overshoots only slightly", () => {
    expect(run(-5, 1 / 60, 3).furthestPast).toBeLessThan(0.5);
  });

  it("lands in the same place whatever the frame rate", () => {
    const smooth = run(-5, 1 / 120, 0.4).x;
    const choppy = run(-5, 1 / 20, 0.4).x;
    expect(choppy).toBeCloseTo(smooth, 1);
  });
});

describe("sheetCell", () => {
  it("reads left to right, then down", () => {
    expect(sheetCell(0)).toEqual({ column: 0, row: 0 });
    const secondRow = (SHEET.seconds / (SHEET.columns * SHEET.rows)) * 8.5;
    expect(sheetCell(secondRow)).toEqual({ column: 0, row: 1 });
  });

  it("stays on the sheet past either end of the clip", () => {
    expect(sheetCell(-3)).toEqual({ column: 0, row: 0 });
    expect(sheetCell(99)).toEqual({ column: 7, row: 7 });
  });
});

describe("sliceFor", () => {
  const whole = { left: 0, width: 1 };

  it("spans the frame from the first panel's edge to the last one's", () => {
    const first = sliceFor(0, 5, 1360, 12, whole);
    const last = sliceFor(4, 5, 1360, 12, whole);
    expect(first.left).toBe(0);
    expect(last.left + last.width).toBeCloseTo(1);
  });

  it("leaves out the picture behind the gap between two panels", () => {
    const a = sliceFor(1, 5, 1360, 12, whole);
    const b = sliceFor(2, 5, 1360, 12, whole);
    expect(b.left - (a.left + a.width)).toBeCloseTo(12 / 1360);
  });

  it("keeps to the part of the frame the layout shows", () => {
    const part = { left: 0.2, width: 0.5 };
    expect(sliceFor(0, 3, 360, 8, part).left).toBeCloseTo(0.2);
    const last = sliceFor(2, 3, 360, 8, part);
    expect(last.left + last.width).toBeCloseTo(0.7);
  });
});
