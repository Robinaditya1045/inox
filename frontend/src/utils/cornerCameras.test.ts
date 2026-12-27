import { describe, expect, it } from "vitest";
import type { VoicePeer } from "../types/rtc";
import { pickCornerCameras, togglePinnedCamera } from "./cornerCameras";

const stream = {} as MediaStream;

function peer(userId: string, overrides: Partial<VoicePeer> = {}): VoicePeer {
  return {
    userId,
    username: userId,
    isLocal: false,
    isMuted: false,
    isCameraOn: true,
    isScreenSharing: false,
    cameraStream: stream,
    ...overrides,
  };
}

function corners(peers: VoicePeer[], pinned: string[] = []) {
  const { left, right } = pickCornerCameras(peers, pinned);
  return [left?.userId ?? null, right?.userId ?? null];
}

const me = peer("me", { isLocal: true });

describe("pickCornerCameras", () => {
  it("puts the other person on the left and you on the right", () => {
    expect(corners([me, peer("ana")])).toEqual(["ana", "me"]);
    expect(corners([peer("ana"), me])).toEqual(["ana", "me"]);
  });

  it("keeps each person in their corner when the other's camera is off", () => {
    expect(corners([me])).toEqual([null, "me"]);
    expect(corners([peer("ana")])).toEqual(["ana", null]);
    expect(corners([])).toEqual([null, null]);
  });

  it("prefers other people to you when there are more than two", () => {
    expect(corners([me, peer("ana"), peer("ben"), peer("cy")])).toEqual([
      "ana",
      "ben",
    ]);
  });

  it("gives pinned people the corners first", () => {
    const room = [me, peer("ana"), peer("ben"), peer("cy")];
    expect(corners(room, ["cy"])).toEqual(["cy", "ana"]);
    expect(corners(room, ["me", "ben"])).toEqual(["ben", "me"]);
  });

  it("ignores cameras that are off or have no video yet, pinned or not", () => {
    const room = [
      peer("ana", { isCameraOn: false }),
      peer("ben", { cameraStream: undefined }),
      peer("cy"),
    ];
    expect(corners(room, ["ana", "ben"])).toEqual(["cy", null]);
  });
});

describe("togglePinnedCamera", () => {
  const on = ["ana", "ben", "cy"];

  it("pins and unpins", () => {
    expect(togglePinnedCamera([], "ana", on)).toEqual(["ana"]);
    expect(togglePinnedCamera(["ana", "ben"], "ana", on)).toEqual(["ben"]);
  });

  it("replaces the oldest pin with a third", () => {
    expect(togglePinnedCamera(["ana", "ben"], "cy", on)).toEqual(["ben", "cy"]);
  });

  it("drops a pin on someone whose camera is off before one in use", () => {
    expect(togglePinnedCamera(["ana", "gone"], "cy", on)).toEqual([
      "ana",
      "cy",
    ]);
  });
});
