import { describe, expect, it } from "vitest";
import { isTalkKey, readKey } from "./keys";

const event = (key: string, rest = {}) => ({
  key,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: "other" as const,
  ...rest,
});
const press = (key: string, rest = {}) => readKey(event(key, rest));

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

describe("the talk key", () => {
  const talks = (key: string, rest = {}) => isTalkKey(event(key, rest));

  it("is T, and no move", () => {
    expect([talks("t"), talks("T"), talks("r")]).toEqual([true, true, false]);
    expect(talks("t", { target: "button" })).toBe(true);
    expect(press("t")).toBeNull();
  });

  it("is a letter while somebody types, and part of shortcuts", () => {
    expect(talks("t", { target: "typing" })).toBe(false);
    expect(talks("t", { ctrlKey: true })).toBe(false);
    expect(talks("t", { repeat: true })).toBe(false);
  });
});
