import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaCaption } from "../types/media";
import { parseCaptionCues, pickCaptionTrack } from "./captions";

describe("parseCaptionCues", () => {
  it("reads cues, strips markup and resolves entities", () => {
    const vtt = [
      "WEBVTT",
      "",
      "intro",
      "00:00:01.000 --> 00:00:04.500 line:90%",
      "<v Narrator>Hello &amp; welcome</v>",
      "<i>second line</i> &lt;3",
      "",
      "01:00.250 --> 01:02.000",
      "No hours here",
    ].join("\n");

    expect(parseCaptionCues(vtt)).toEqual([
      { start: 1, end: 4.5, lines: ["Hello & welcome", "second line <3"] },
      { start: 60.25, end: 62, lines: ["No hours here"] },
    ]);
  });

  it("handles CRLF files and comma millisecond separators", () => {
    const vtt = "WEBVTT\r\n\r\n1:00:00,5 --> 1:00:01,25\r\nLate cue\r\n";
    expect(parseCaptionCues(vtt)).toEqual([
      { start: 3600.5, end: 3601.25, lines: ["Late cue"] },
    ]);
  });

  it("skips blocks that are not valid cues and sorts the rest", () => {
    const vtt = [
      "WEBVTT",
      "",
      "NOTE this is a comment",
      "",
      "00:00:09.000 --> 00:00:10.000",
      "Later",
      "",
      "00:00:05.000 --> 00:00:05.000",
      "Zero length",
      "",
      "garbage --> 00:00:02.000",
      "Bad start",
      "",
      "00:00:01.000 --> 00:00:02.000",
      "Earlier",
    ].join("\n");

    expect(parseCaptionCues(vtt).map((c) => c.lines[0])).toEqual([
      "Earlier",
      "Later",
    ]);
  });
});

function track(language: string, is_default = false): MediaCaption {
  return {
    id: language,
    media_asset_id: "a1",
    language,
    label: language,
    url: `https://cdn.test/captions/${language}.vtt`,
    cue_count: 1,
    is_default,
  };
}

describe("pickCaptionTrack", () => {
  afterEach(() => vi.unstubAllGlobals());

  const tracks = [track("en"), track("pt-BR"), track("fr", true)];

  it("returns nothing without tracks", () => {
    expect(pickCaptionTrack([], "en")).toBeNull();
  });

  it("honours the viewer's last choice, case-insensitively", () => {
    expect(pickCaptionTrack(tracks, "PT-br")?.language).toBe("pt-BR");
  });

  it("falls back to the same language in another region", () => {
    expect(pickCaptionTrack(tracks, "pt-PT")?.language).toBe("pt-BR");
  });

  it("uses the video's default when there is no preference", () => {
    expect(pickCaptionTrack(tracks, null)?.language).toBe("fr");
  });

  it("then matches the browser's language, then takes the first", () => {
    vi.stubGlobal("navigator", { language: "pt-PT" });
    const noDefault = [track("en"), track("pt-BR")];
    expect(pickCaptionTrack(noDefault, null)?.language).toBe("pt-BR");

    vi.stubGlobal("navigator", { language: "ja-JP" });
    expect(pickCaptionTrack(noDefault, null)?.language).toBe("en");
  });
});
