import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TooltipProvider } from "../common/Tooltip";
import { CameraPanel } from "./CameraPanel";
import type { RTCConnectionState, VoicePeer } from "../../types/rtc";

const rtc = vi.hoisted(() => ({
  peers: [] as unknown[],
  speakingIds: new Set<string>(),
  connectionState: "connected",
  connectAudio: () => Promise.resolve(),
}));
const permissions = vi.hoisted(() => ({ can_stream_audio: true }));

vi.mock("../../hooks/useRTC", () => ({ useRTC: () => rtc }));
vi.mock("../../hooks/usePermissions", () => ({
  usePermissions: () => permissions,
}));

function peer(username: string, overrides: Partial<VoicePeer> = {}): VoicePeer {
  return {
    userId: username,
    username,
    isLocal: false,
    isMuted: false,
    isCameraOn: true,
    isScreenSharing: false,
    cameraStream: {} as MediaStream,
    ...overrides,
  };
}

function render(
  peers: VoicePeer[],
  connectionState: RTCConnectionState = "connected",
) {
  rtc.peers = peers;
  rtc.connectionState = connectionState;
  return renderToStaticMarkup(
    <TooltipProvider>
      <CameraPanel pinnedIds={[]} onTogglePin={() => {}} />
    </TooltipProvider>,
  );
}

const countVideos = (html: string) => html.split("<video").length - 1;

describe("CameraPanel", () => {
  beforeEach(() => {
    permissions.can_stream_audio = true;
  });

  it("is absent while nobody has a camera on", () => {
    expect(render([])).toBe("");
    expect(render([peer("ana", { isCameraOn: false })])).toBe("");
  });

  it("shows only the people whose camera is on, you included", () => {
    const html = render([
      peer("me", { isLocal: true }),
      peer("ana"),
      peer("ben", { isCameraOn: false }),
    ]);
    expect(countVideos(html)).toBe(2);
    expect(html).toContain(">You<");
    expect(html).toContain(">ana<");
    expect(html).not.toContain("ben");
  });

  it("stands an avatar in for video that has not arrived", () => {
    const html = render([peer("ana", { cameraStream: undefined })]);
    expect(countVideos(html)).toBe(0);
    expect(html).toContain(">ana<");
  });

  it("offers pinning only when there are more cameras than corners", () => {
    expect(render([peer("ana"), peer("ben")])).not.toContain("to full screen");
    expect(render([peer("ana"), peer("ben"), peer("cy")])).toContain(
      'aria-label="Pin cy to full screen"',
    );
  });

  it("offers the way into the call to someone outside it", () => {
    const outside = [peer("ana", { cameraStream: undefined })];
    const html = render(outside, "disconnected");
    expect(html).toContain("ana&#x27;s camera is on");
    expect(html).toContain("Join voice");

    permissions.can_stream_audio = false;
    expect(render(outside, "disconnected")).toBe("");
  });
});
