import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rtcService } from "./rtc.service";

/** As much of a browser's connection as joining a call touches. */
class FakePeerConnection {
  static all: FakePeerConnection[] = [];
  signalingState = "stable";
  localDescription: { sdp: string } | null = null;
  onnegotiationneeded: (() => void) | null = null;
  /** Steps begun, whether or not they will ever finish. */
  steps = 0;
  private closed = false;
  private readonly name = `offer-${FakePeerConnection.all.length}`;

  constructor() {
    FakePeerConnection.all.push(this);
  }
  /** Browsers leave a step unsettled for good when the connection closes on it. */
  private step(finish: () => void): Promise<void> {
    this.steps += 1;
    return new Promise((resolve) =>
      setTimeout(() => {
        if (this.closed) return;
        finish();
        resolve();
      }),
    );
  }
  setLocalDescription() {
    return this.step(() => {
      this.localDescription = { sdp: this.name };
    });
  }
  setRemoteDescription() {
    return this.step(() => {});
  }
  close() {
    this.closed = true;
  }
}

async function join() {
  const offers: string[] = [];
  await rtcService.initialize({
    onSignal: (_type, sdp) => offers.push(sdp),
    onIceCandidate: () => {},
    onRemoteTrack: () => {},
    onRemoteTrackEnded: () => {},
    onConnectionStateChange: () => {},
  });
  FakePeerConnection.all.at(-1)!.onnegotiationneeded!();
  return offers;
}

describe("rtcService", () => {
  beforeEach(() => {
    FakePeerConnection.all = [];
    vi.stubGlobal("RTCPeerConnection", FakePeerConnection);
  });
  afterEach(() => {
    rtcService.close();
    vi.unstubAllGlobals();
  });

  it("can join again after a call that ended mid-negotiation", async () => {
    await join();
    // Not vi.waitFor, whose first retry comes after the step has finished.
    while (FakePeerConnection.all[0].steps === 0) await Promise.resolve();
    rtcService.close();

    const offers = await join();
    await vi.waitFor(() => expect(offers).toEqual(["offer-1"]));
  });

  it("drops what was queued for a call that has ended", async () => {
    const first = await join();
    void rtcService.handleOffer("from the server");
    const second = await join();

    await vi.waitFor(() => expect(second).toEqual(["offer-1"]));
    expect(first).toEqual([]);
  });
});
