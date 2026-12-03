import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerCenterOverlay } from "./PlayerCenterOverlay";
import { PlayerTransport } from "./PlayerTransport";
import { LiveStatusBar } from "./LiveStatusBar";

const noop = () => {};

function overlay(
  overrides: Partial<Parameters<typeof PlayerCenterOverlay>[0]>,
) {
  return renderToStaticMarkup(
    <PlayerCenterOverlay
      hasMedia
      loadError={null}
      isBuffering={false}
      isPlaying={false}
      isLive={false}
      canControl
      onPlayClick={noop}
      {...overrides}
    />,
  );
}

describe("PlayerCenterOverlay", () => {
  it("invites a controller to open the library when nothing is chosen", () => {
    expect(overlay({ hasMedia: false, onOpenLibrary: noop })).toContain(
      "Open Library",
    );
    const viewer = overlay({
      hasMedia: false,
      canControl: false,
      onOpenLibrary: noop,
    });
    expect(viewer).toContain("The host will pick something to watch.");
    expect(viewer).not.toContain("Open Library");
  });

  it("shows a load error ahead of every other state", () => {
    const html = overlay({
      loadError: "Stream unavailable",
      isBuffering: true,
      isPlaying: true,
    });
    expect(html).toContain("Stream unavailable");
    expect(html).not.toContain("Buffering");
  });

  it("shows buffering only while playing", () => {
    expect(overlay({ isBuffering: true, isPlaying: true })).toContain(
      'aria-label="Buffering"',
    );
    expect(overlay({ isBuffering: true, isPlaying: false })).toContain(
      'aria-label="Play Video"',
    );
  });

  it("is empty while playing smoothly", () => {
    expect(overlay({ isPlaying: true })).toBe("");
  });

  it("tells a viewer who cannot control an on-demand video that the host paused it", () => {
    expect(overlay({ canControl: false })).toContain("Paused by the host");
    // A live stream pauses per viewer, so anyone gets a play button.
    expect(overlay({ canControl: false, isLive: true })).toContain(
      'aria-label="Play Video"',
    );
  });
});

function transport(overrides: Partial<Parameters<typeof PlayerTransport>[0]>) {
  return renderToStaticMarkup(
    <PlayerTransport
      isLive={false}
      canControl
      isPlaying={false}
      onPlayClick={noop}
      onSkip={noop}
      isMuted={false}
      volume={0.8}
      onToggleMute={noop}
      onVolumeChange={noop}
      {...overrides}
    />,
  );
}

describe("PlayerTransport", () => {
  it("offers skip buttons on on-demand video to those who can control it", () => {
    expect(transport({})).toContain("Rewind 10 seconds");
    expect(transport({ canControl: false })).not.toContain("Rewind 10 seconds");
    expect(transport({ isLive: true })).not.toContain("Rewind 10 seconds");
  });

  it("locks play for viewers who cannot control an on-demand video", () => {
    const html = transport({ canControl: false });
    expect(html).toContain("disabled");
    expect(html).toContain("Only people who can control playback can do this");
    expect(transport({ canControl: false, isLive: true })).not.toContain(
      "disabled",
    );
  });

  it("shows muted at zero volume and reports the level", () => {
    expect(transport({ volume: 0 })).toContain('aria-label="Unmute Audio"');
    expect(transport({ volume: 0.8 })).toContain('aria-valuetext="80%"');
    expect(transport({ isMuted: true })).toContain('aria-valuetext="0%"');
  });
});

describe("LiveStatusBar", () => {
  it("reports lag, interruptions and who sets the pace", () => {
    const html = renderToStaticMarkup(
      <LiveStatusBar
        behindEdge={3.25}
        liveStatus={{ status: "down", message: "" }}
        leaderName="Ana"
        isLeader={false}
      />,
    );
    expect(html).toContain("behind by 3.3s");
    expect(html).toContain("The broadcast was interrupted.");
    expect(html).toContain("Following Ana");
  });

  it("stays quiet when close to the edge and healthy", () => {
    const html = renderToStaticMarkup(
      <LiveStatusBar
        behindEdge={0.5}
        liveStatus={null}
        leaderName={null}
        isLeader={false}
      />,
    );
    expect(html).not.toContain("behind by");
    expect(html).not.toContain("Following");
  });
});
