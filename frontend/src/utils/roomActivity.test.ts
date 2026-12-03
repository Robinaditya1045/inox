import { describe, expect, it } from "vitest";
import type { MediaAsset } from "../types/media";
import type { Room, RoomActivity } from "../types/room";
import {
  describeMedia,
  isStreaming,
  sortRoomsByActivity,
} from "./roomActivity";

function room(id: string, activity?: RoomActivity): Room {
  return {
    id,
    name: id,
    owner_id: "owner",
    is_private: false,
    created_at: "2026-01-01T00:00:00Z",
    activity,
  };
}

function asset(overrides: Partial<MediaAsset>): MediaAsset {
  return {
    id: "a1",
    title: "Library Title",
    description: "",
    source_url: "",
    status: "ready",
    duration_seconds: 0,
    progress: 100,
    thumbnail_url: "",
    hls_master_url: "",
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

describe("sortRoomsByActivity", () => {
  it("puts streaming rooms first, then occupied rooms, by viewers, keeping ties stable", () => {
    const rooms = [
      room("idle-a"),
      room("occupied", { viewers: 2, is_playing: false }),
      room("streaming-small", { viewers: 1, is_playing: true }),
      room("idle-b"),
      room("streaming-big", { viewers: 5, is_playing: true }),
      room("empty-but-playing", { viewers: 0, is_playing: true }),
    ];

    expect(sortRoomsByActivity(rooms).map((r) => r.id)).toEqual([
      "streaming-big",
      "streaming-small",
      "occupied",
      "idle-a",
      "idle-b",
      "empty-but-playing",
    ]);
  });

  it("does not mutate its input", () => {
    const rooms = [room("a"), room("b", { viewers: 1, is_playing: true })];
    sortRoomsByActivity(rooms);
    expect(rooms.map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("needs someone watching for a room to count as streaming", () => {
    expect(isStreaming(room("x", { viewers: 0, is_playing: true }))).toBe(
      false,
    );
    expect(isStreaming(room("x", { viewers: 1, is_playing: true }))).toBe(true);
    expect(isStreaming(room("x"))).toBe(false);
  });
});

describe("describeMedia", () => {
  const library = [
    asset({
      title: "Transcoded Film",
      hls_master_url: "https://cdn.test/media/stream/hls/a1/master.m3u8",
      thumbnail_url: "https://cdn.test/thumbs/a1.jpg",
    }),
    asset({
      id: "a2",
      title: "Raw Upload",
      source_url: "https://cdn.test/raw/a2.mp4",
    }),
  ];

  it("names library videos by URL, ignoring query strings", () => {
    expect(
      describeMedia(
        "https://cdn.test/media/stream/hls/a1/master.m3u8?token=abc",
        library,
      ),
    ).toEqual({
      title: "Transcoded Film",
      thumbnailUrl: "https://cdn.test/thumbs/a1.jpg",
      isLive: false,
    });
    expect(describeMedia("https://cdn.test/raw/a2.mp4", library).title).toBe(
      "Raw Upload",
    );
  });

  it("knows the default stream every new room starts on", () => {
    expect(
      describeMedia("https://media.w3.org/2010/05/bunny/movie.mp4", []),
    ).toEqual({
      title: "Big Buck Bunny",
      isLive: false,
    });
  });

  it("falls back to the folder when the file is named after its role", () => {
    expect(
      describeMedia(
        "https://videos.example.com/big-buck_bunny/master.m3u8",
        [],
      ),
    ).toEqual({
      title: "big buck bunny",
      isLive: false,
      source: "videos.example.com",
    });
  });

  it("decodes file names and drops the extension", () => {
    expect(
      describeMedia("https://x.test/files/My%20Holiday.mp4", []).title,
    ).toBe("My Holiday");
  });

  it("prefers the server's kind over guessing from the URL", () => {
    const liveUrl = "https://api.test/api/v1/live/news/master.m3u8";
    expect(describeMedia(liveUrl, []).isLive).toBe(true);
    expect(describeMedia(liveUrl, [], "vod").isLive).toBe(false);
  });

  it("returns an unparseable URL as its own title", () => {
    expect(describeMedia("not a url", [])).toEqual({
      title: "not a url",
      isLive: false,
      source: undefined,
    });
  });
});
