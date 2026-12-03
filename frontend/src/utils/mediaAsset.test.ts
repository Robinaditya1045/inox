import { describe, expect, it } from "vitest";
import type { MediaAsset, MediaStatus, Playlist } from "../types/media";
import {
  formatDuration,
  formatTotalDuration,
  getPlayUrl,
  getResolutionLabel,
  isLiveAsset,
  playlistDuration,
  queueFromPlaylist,
} from "./mediaAsset";

function asset(id: string, overrides: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id,
    title: `Title ${id}`,
    description: "",
    source_url: `https://cdn.test/raw/${id}.mp4`,
    status: "ready",
    duration_seconds: 60,
    progress: 100,
    thumbnail_url: "",
    hls_master_url: "",
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

function playlist(statuses: MediaStatus[]): Playlist {
  return {
    id: "p1",
    owner_id: "u1",
    name: "Movie night",
    description: "",
    created_at: "",
    updated_at: "",
    items: statuses.map((status, i) => ({
      id: `item-${i}`,
      playlist_id: "p1",
      media_asset_id: `a${i}`,
      position: i,
      added_at: "",
      media: asset(`a${i}`, { status, duration_seconds: (i + 1) * 100 }),
    })),
  };
}

describe("getPlayUrl / isLiveAsset", () => {
  it("prefers the HLS master over the source", () => {
    expect(
      getPlayUrl(
        asset("a", { hls_master_url: "https://cdn.test/hls/a/master.m3u8" }),
      ),
    ).toBe("https://cdn.test/hls/a/master.m3u8");
    expect(getPlayUrl(asset("a"))).toBe("https://cdn.test/raw/a.mp4");
  });

  it("treats live kind or a live-proxy URL as live", () => {
    expect(isLiveAsset(asset("a", { kind: "live" }))).toBe(true);
    expect(
      isLiveAsset(
        asset("a", {
          hls_master_url: "https://api.test/api/v1/live/news/master.m3u8",
        }),
      ),
    ).toBe(true);
    expect(isLiveAsset(asset("a"))).toBe(false);
  });
});

describe("duration formatting", () => {
  it("formats running time like a player", () => {
    expect(formatDuration(245)).toBe("4:05");
    expect(formatDuration(3729)).toBe("1:02:09");
    expect(formatDuration(0)).toBe("");
    expect(formatDuration(undefined)).toBe("");
  });

  it("formats total time in words, never as zero minutes", () => {
    expect(formatTotalDuration(4320)).toBe("1 hr 12 min");
    expect(formatTotalDuration(3600)).toBe("1 hr");
    expect(formatTotalDuration(480)).toBe("8 min");
    expect(formatTotalDuration(10)).toBe("1 min");
    expect(formatTotalDuration(0)).toBe("");
  });
});

describe("getResolutionLabel", () => {
  it("reports the tallest rendition", () => {
    const renditions = ["480p", "1080p", "720p"].map((resolution, i) => ({
      id: `r${i}`,
      media_asset_id: "a",
      resolution,
      bitrate_kbps: 0,
      playlist_url: "",
      created_at: "",
    }));
    expect(getResolutionLabel(asset("a", { renditions }))).toBe("1080p");
    expect(getResolutionLabel(asset("a"))).toBeNull();
  });
});

describe("queueFromPlaylist", () => {
  it("leaves out unplayable videos and moves the start index past them", () => {
    const queue = queueFromPlaylist(
      playlist(["failed", "ready", "processing", "ready"]),
      3,
    );
    expect(queue).not.toBeNull();
    expect(queue!.items.map((i) => i.media_asset_id)).toEqual(["a1", "a3"]);
    expect(queue!.index).toBe(1);
    expect(queue!.title).toBe("Movie night");
    expect(queue!.playlist_id).toBe("p1");
  });

  it("starts at the beginning when the chosen start is unplayable", () => {
    expect(queueFromPlaylist(playlist(["ready", "failed"]), 1)!.index).toBe(0);
  });

  it("has no queue when nothing is playable", () => {
    expect(queueFromPlaylist(playlist(["failed", "pending"]))).toBeNull();
  });

  it("sums the running time of every item", () => {
    expect(playlistDuration(playlist(["ready", "failed", "ready"]))).toBe(600);
  });
});
