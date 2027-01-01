import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RTCConnectionState } from "../../types/rtc";
import { CallControls } from "./CallControls";
import { renderGame } from "./sampleGame";

const rtc = vi.hoisted(() => ({
  connectionState: "disconnected" as string,
  peers: [] as unknown[],
  isAudioMuted: false,
  isDeafened: false,
  isCameraOn: false,
}));
const permissions = vi.hoisted(() => ({
  can_stream_audio: true,
  can_stream_video: true,
  can_share_screen: true,
}));
vi.mock("../../hooks/useRTC", () => ({ useRTC: () => rtc }));
vi.mock("../../hooks/usePermissions", () => ({
  usePermissions: () => permissions,
}));

const labels = (connectionState: RTCConnectionState) => {
  rtc.connectionState = connectionState;
  const { html } = renderGame(<CallControls />, {});
  return [...html.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map(
    (m) => m[1],
  );
};

describe("the call at a table", () => {
  beforeEach(() => {
    Object.assign(permissions, {
      can_stream_audio: true,
      can_stream_video: true,
    });
  });

  it("is joined, left and joined again", () => {
    expect(labels("disconnected")).toEqual(["Join voice"]);
    expect(labels("connecting")).toEqual([]);
    expect(labels("failed")).toEqual(["Reconnect voice", "Leave voice"]);
    expect(labels("connected")).toEqual([
      "Mute microphone",
      "Turn on camera",
      "Deafen",
      "Leave voice",
    ]);
  });

  it("offers only what a person may do", () => {
    permissions.can_stream_video = false;
    expect(labels("connected")).not.toContain("Turn on camera");
    permissions.can_stream_audio = false;
    expect(labels("disconnected")).toEqual([]);
  });
});
