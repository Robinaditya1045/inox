import { describe, expect, it } from "vitest";
import { clockNow } from "./clock";

const clock = { seat: 1, left_ms: 20_000, of_ms: 30_000, bank_ms: 45_000 };

describe("the clock of whoever has to act", () => {
  it("runs on between two messages from the table", () => {
    expect(clockNow(clock, 0, 60)).toEqual({
      seconds: 20,
      left: 20 / 30,
      bank: false,
    });
    expect(clockNow(clock, 5500, 60)).toMatchObject({ seconds: 15 });
    expect(clockNow(clock, 19_999, 60)).toMatchObject({ seconds: 1 });
  });

  it("goes on with their time bank, and then stands still", () => {
    expect(clockNow(clock, 20_000, 60)).toEqual({
      seconds: 45,
      left: 45 / 60,
      bank: true,
    });
    expect(clockNow(clock, 50_000, 60)).toMatchObject({
      seconds: 15,
      bank: true,
    });
    expect(clockNow(clock, 90_000, 60)).toEqual({
      seconds: 0,
      left: 0,
      bank: true,
    });
  });

  it("has no bank at some tables", () => {
    const none = { ...clock, bank_ms: 0 };
    expect(clockNow(none, 25_000, 0)).toEqual({
      seconds: 0,
      left: 0,
      bank: false,
    });
  });
});
