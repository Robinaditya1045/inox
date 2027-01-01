import { describe, expect, it } from "vitest";
import { readKey } from "./keys";

const press = (key: string, rest = {}) =>
  readKey({
    key,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    target: "other",
    ...rest,
  });

describe("keys at the table", () => {
  it("make moves", () => {
    expect(press("f")).toBe("fold");
    expect(press("F")).toBe("fold");
    expect(press("c")).toBe("call");
    expect(press("r")).toBe("raise");
    expect(press("Enter")).toBe("yes");
    expect(press("Escape")).toBe("no");
  });

  it("leave everything else alone, Space first of all", () => {
    for (const key of [" ", "Tab", "a", "1", "ArrowUp", "Shift"]) {
      expect(press(key)).toBeNull();
    }
  });

  it("do nothing while somebody types, holds a key or uses a shortcut", () => {
    for (const key of ["f", "c", "r", "Enter", "Escape"]) {
      expect(press(key, { target: "typing" })).toBeNull();
      expect(press(key, { repeat: true })).toBeNull();
    }
    expect(press("r", { ctrlKey: true })).toBeNull();
    expect(press("c", { metaKey: true })).toBeNull();
    expect(press("f", { altKey: true })).toBeNull();
  });

  it("let Enter press the button that has the focus", () => {
    expect(press("Enter", { target: "button" })).toBeNull();
    expect(press("f", { target: "button" })).toBe("fold");
    expect(press("Escape", { target: "button" })).toBe("no");
  });
});
