import { describe, expect, it } from "vitest";
import { qualityLabel } from "./playerOptions";

describe("qualityLabel", () => {
  it("names a full-height picture by its height", () => {
    expect(qualityLabel({ width: 1920, height: 1080 })).toBe("1080p");
    expect(qualityLabel({ width: 854, height: 480 })).toBe("480p");
  });

  it("names a widescreen film by the rung it was encoded for", () => {
    expect(qualityLabel({ width: 1920, height: 804 })).toBe("1080p");
    expect(qualityLabel({ width: 1280, height: 536 })).toBe("720p");
    expect(qualityLabel({ width: 852, height: 356 })).toBe("480p");
  });

  it("keeps the height of pictures narrower than 16:9", () => {
    expect(qualityLabel({ width: 640, height: 480 })).toBe("480p");
    expect(qualityLabel({ width: 1080, height: 1920 })).toBe("1920p");
  });

  it("falls back to whichever dimension the manifest gives", () => {
    expect(qualityLabel({ width: 0, height: 720 })).toBe("720p");
    expect(qualityLabel({ width: 0, height: 0 })).toBeNull();
  });
});
