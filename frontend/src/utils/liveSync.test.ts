import { afterEach, describe, expect, it, vi } from "vitest";
import type Hls from "hls.js";
import {
  clampToSeekable,
  driftAction,
  isLiveMediaUrl,
  liveEdgeTime,
  roomLocalTime,
  secondsBehindTarget,
  toLocalTime,
  toStreamPosition,
} from "./liveSync";

interface Fragment {
  sn: number | "initSegment";
  cc: number;
  start: number;
  duration: number;
}

/** Just enough of hls.js for the fragment lookups: levels with parsed details. */
function fakeHls(
  fragments: Fragment[],
  opts: { currentLevel?: number; loadLevel?: number } = {},
): Hls {
  return {
    currentLevel: opts.currentLevel ?? 0,
    loadLevel: opts.loadLevel ?? 0,
    levels: [{ details: { fragments } }],
  } as unknown as Hls;
}

/** A <video> whose seekable window is [start, end] and whose playhead is at currentTime. */
function fakeVideo(
  start: number,
  end: number,
  currentTime = 0,
): HTMLVideoElement {
  const ranges = start === end ? [] : [[start, end]];
  return {
    currentTime,
    seekable: {
      length: ranges.length,
      start: (i: number) => ranges[i][0],
      end: (i: number) => ranges[i][1],
    },
  } as unknown as HTMLVideoElement;
}

// Two viewers see the same segments at different local times: this one joined
// later, so its timeline is offset by 600s from the leader's.
const leaderFragments: Fragment[] = [
  { sn: "initSegment", cc: 0, start: 0, duration: 0 },
  { sn: 100, cc: 0, start: 600, duration: 6 },
  { sn: 101, cc: 0, start: 606, duration: 6 },
  { sn: 102, cc: 1, start: 612, duration: 6 },
];
const followerFragments: Fragment[] = leaderFragments.map((f) => ({
  ...f,
  start: f.start === 0 ? 0 : f.start - 600,
}));

describe("driftAction", () => {
  it("ignores drift inside the deadband", () => {
    expect(driftAction(0.1)).toEqual({ rate: 1, seek: false });
    expect(driftAction(-0.1)).toEqual({ rate: 1, seek: false });
  });

  it("nudges gently for small gaps, in the direction that closes them", () => {
    expect(driftAction(0.5)).toEqual({ rate: 1.02, seek: false });
    expect(driftAction(-0.5)).toEqual({ rate: 0.98, seek: false });
  });

  it("nudges firmly for larger gaps", () => {
    expect(driftAction(2)).toEqual({ rate: 1.08, seek: false });
    expect(driftAction(-2)).toEqual({ rate: 0.92, seek: false });
  });

  it("seeks only when the gap is too wide to close by rate", () => {
    expect(driftAction(4.5)).toEqual({ rate: 1, seek: true });
    expect(driftAction(-10)).toEqual({ rate: 1, seek: true });
  });
});

describe("stream position conversion", () => {
  it("names the segment and offset under the playhead", () => {
    const hls = fakeHls(leaderFragments);
    expect(toStreamPosition(hls, 608.5)).toEqual({
      sn: 101,
      cc: 0,
      offset: 2.5,
    });
  });

  it("maps a position onto another viewer's differently-offset timeline", () => {
    const position = toStreamPosition(fakeHls(leaderFragments), 613)!;
    expect(position).toEqual({ sn: 102, cc: 1, offset: 1 });
    expect(toLocalTime(fakeHls(followerFragments), position)).toBe(13);
  });

  it("refuses a segment from a different discontinuity", () => {
    expect(
      toLocalTime(fakeHls(followerFragments), { sn: 102, cc: 0, offset: 1 }),
    ).toBeNull();
  });

  it("reports null outside the window or before any level has parsed", () => {
    expect(toStreamPosition(fakeHls(leaderFragments), 5000)).toBeNull();
    expect(
      toLocalTime(fakeHls(followerFragments), { sn: 1, cc: 0, offset: 0 }),
    ).toBeNull();
    const empty = {
      currentLevel: -1,
      loadLevel: -1,
      levels: [],
    } as unknown as Hls;
    expect(toStreamPosition(empty, 1)).toBeNull();
  });

  it("falls back to any parsed level before ABR has picked one", () => {
    const hls = fakeHls(leaderFragments, { currentLevel: -1, loadLevel: -1 });
    expect(toStreamPosition(hls, 600)).toEqual({ sn: 100, cc: 0, offset: 0 });
  });
});

describe("roomLocalTime", () => {
  afterEach(() => vi.useRealTimers());

  it("advances the anchor by its age plus the time since it arrived", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const receivedAt = Date.now();
    vi.setSystemTime(11_500);

    const local = roomLocalTime(
      fakeHls(followerFragments),
      { sn: 101, cc: 0, offset: 2 },
      receivedAt,
      500,
    );
    // 6 (segment start) + 2 (offset) + 1.5s since receipt + 0.5s age.
    expect(local).toBeCloseTo(10, 5);
  });
});

describe("isLiveMediaUrl", () => {
  it("recognises master playlists on the live proxy only", () => {
    expect(
      isLiveMediaUrl("https://api.test/api/v1/live/news/master.m3u8"),
    ).toBe(true);
    expect(
      isLiveMediaUrl("https://api.test/media/stream/hls/a/master.m3u8"),
    ).toBe(false);
    expect(isLiveMediaUrl("https://api.test/api/v1/live/news/p/abc")).toBe(
      false,
    );
  });
});

describe("seekable window helpers", () => {
  it("measures lag beyond hls.js's own target latency", () => {
    const video = fakeVideo(0, 100, 70);
    expect(secondsBehindTarget(video, { targetLatency: 18 })).toBe(12);
    expect(secondsBehindTarget(video, { targetLatency: 40 })).toBe(0);
    expect(secondsBehindTarget(video, null)).toBe(30);
  });

  it("keeps seek targets half a second inside the window", () => {
    const video = fakeVideo(10, 100);
    expect(clampToSeekable(video, 0)).toBe(10.5);
    expect(clampToSeekable(video, 500)).toBe(99.5);
    expect(clampToSeekable(video, 50)).toBe(50);
  });

  it("leaves targets alone when there is no usable window", () => {
    expect(clampToSeekable(fakeVideo(0, 0), 42)).toBe(42);
    expect(liveEdgeTime(fakeVideo(0, 0))).toBeNull();
    expect(liveEdgeTime(fakeVideo(10, 100))).toBe(99.5);
  });
});
