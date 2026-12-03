import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeMediaUrl } from "./mediaUrl";
import { hueFor } from "./avatarHue";

describe("normalizeMediaUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("moves local MinIO URLs onto the stream proxy", () => {
    vi.stubEnv("VITE_MEDIA_STREAM_BASE_URL", "https://api.test/media/stream/");
    expect(
      normalizeMediaUrl("http://localhost:9000/inox-media/hls/a/master.m3u8"),
    ).toBe("https://api.test/media/stream/hls/a/master.m3u8");
    expect(normalizeMediaUrl("http://127.0.0.1:9000/raw/a.mp4")).toBe(
      "https://api.test/media/stream/raw/a.mp4",
    );
  });

  it("rewrites hard-coded localhost:8080 URLs when served over HTTPS", () => {
    vi.stubEnv("VITE_MEDIA_STREAM_BASE_URL", "https://api.test/media/stream");
    expect(
      normalizeMediaUrl("http://localhost:8080/media/stream/hls/a/seg1.ts"),
    ).toBe("https://api.test/media/stream/hls/a/seg1.ts");
  });

  it("leaves localhost:8080 alone for a plain-HTTP local setup", () => {
    vi.stubEnv(
      "VITE_MEDIA_STREAM_BASE_URL",
      "http://localhost:8080/media/stream",
    );
    const url = "http://localhost:8080/media/stream/hls/a/seg1.ts";
    expect(normalizeMediaUrl(url)).toBe(url);
  });

  it("passes other URLs through and maps empty input to an empty string", () => {
    expect(normalizeMediaUrl("https://videos.example.com/a.mp4")).toBe(
      "https://videos.example.com/a.mp4",
    );
    expect(normalizeMediaUrl(undefined)).toBe("");
    expect(normalizeMediaUrl(null)).toBe("");
  });
});

describe("hueFor", () => {
  it("gives the same name the same colour, from the eight-hue palette", () => {
    expect(hueFor("robin")).toBe(hueFor("robin"));
    const hues = new Set(
      ["a", "b", "robin", "watch party", "", "Zoë"].map((name) => hueFor(name)),
    );
    for (const hue of hues) {
      expect(hue).toMatch(/^var\(--avatar-hue-[0-7]\)$/);
    }
  });
});
