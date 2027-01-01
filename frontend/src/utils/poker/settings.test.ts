import { describe, expect, it } from "vitest";
import {
  asForm,
  DEFAULT_SETTINGS,
  PRESETS,
  presetOf,
  readForm,
  withBlind,
  withStart,
} from "./settings";

// The limits are the server's: Settings.Check in backend/internal/game/settings.go.
describe("table settings", () => {
  it("begin as a friendly game", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      seats: 6,
      small: 5,
      ante: 0,
      start: 1000,
      rebuys: true,
      approve: false,
      act: 30,
      bank: 60,
      pause: 5,
    });
    expect(readForm(asForm(DEFAULT_SETTINGS))).toEqual({
      settings: DEFAULT_SETTINGS,
      errors: {},
    });
  });

  it("have three presets, which are about time to act", () => {
    expect(PRESETS.map((p) => [p.label, p.act])).toEqual([
      ["Casual", 60],
      ["Standard", 30],
      ["Fast", 15],
    ]);
    const form = asForm(DEFAULT_SETTINGS);
    expect(presetOf(form)).toBe("standard");
    expect(presetOf({ ...form, act: "15" })).toBe("fast");
    expect(presetOf({ ...form, act: "25" })).toBeNull();
  });

  it.each([
    ["seats", "1", "2 to 9"],
    ["seats", "10", "2 to 9"],
    ["small", "0", "1 to 500"],
    ["small", "501", "1 to 500"],
    ["ante", "11", "0 to 10"],
    ["start", "199", "200 to 5,000"],
    ["start", "5001", "200 to 5,000"],
    ["act", "14", "15 to 60"],
    ["act", "61", "15 to 60"],
    ["bank", "121", "0 to 120"],
    ["pause", "2", "3 to 15"],
    ["pause", "", "3 to 15"],
    ["start", "lots", "200 to 5,000"],
  ] as const)("refuse %s of %j", (field, text, limits) => {
    const read = readForm({ ...asForm(DEFAULT_SETTINGS), [field]: text });
    expect(read.errors).toEqual({ [field]: limits });
    expect(read.settings).toBeNull();
  });

  it("read amounts the way people type them", () => {
    const form = { ...asForm(DEFAULT_SETTINGS), small: "10", start: "2k" };
    expect(readForm(form).settings).toMatchObject({ small: 10, start: 2000 });
  });

  it("blame only the blind when the blind isn't a number", () => {
    const form = { ...asForm(DEFAULT_SETTINGS), small: "" };
    expect(readForm(form).errors).toEqual({ small: "1 to 500" });
  });

  it("keep everyone at 100 big blinds until somebody decides otherwise", () => {
    const form = asForm(DEFAULT_SETTINGS);
    expect(withBlind(form, "25")).toMatchObject({ small: "25", start: "5000" });
    // Half typed, and then finished
    const cleared = withBlind(form, "");
    expect(cleared).toMatchObject({ small: "", start: "1000" });
    expect(withBlind(withBlind(cleared, "2"), "25")).toMatchObject({
      start: "5000",
    });
    const decided = withStart(form, "1500");
    expect(withBlind(decided, "25")).toMatchObject({
      small: "25",
      start: "1500",
    });
    // A table that already has something else keeps it.
    const short = asForm({ ...DEFAULT_SETTINGS, start: 400 });
    expect(withBlind(short, "10")).toMatchObject({ start: "400" });
  });
});
