import { describe, expect, it } from "vitest";
import { CallWatch, type CallNow } from "./callWatch";

const inCall: CallNow = {
  connection: "connected",
  hasMicrophone: true,
  isSocketOpen: true,
  mayTalk: true,
};
const lost: CallNow = { ...inCall, connection: "failed" };

describe("a call that was lost", () => {
  it("is joined again after a moment, and then less and less often", () => {
    const watch = new CallWatch();
    expect(watch.wait(inCall)).toBeNull();
    const waits = [1, 2, 3, 4, 5].map(() => {
      const wait = watch.wait(lost);
      // Asking twice changes nothing: React may run an effect again.
      expect(watch.wait(lost)).toBe(wait);
      watch.tried();
      watch.wait({ ...inCall, connection: "connecting" });
      return wait;
    });
    expect(waits).toEqual([3000, 5000, 10000, 20000, 20000]);
  });

  it("starts from the beginning once it was up again", () => {
    const watch = new CallWatch();
    watch.wait(inCall);
    watch.wait(lost);
    watch.tried();
    watch.wait(inCall);
    expect(watch.wait(lost)).toBe(3000);
  });

  it("waits for the room's socket, which carries the handshake", () => {
    const watch = new CallWatch();
    watch.wait(inCall);
    expect(watch.wait({ ...lost, isSocketOpen: false })).toBeNull();
    expect(watch.wait(lost)).toBe(3000);
  });

  it("stays left after hanging up, moving to another tab or being sent out", () => {
    const watch = new CallWatch();
    watch.wait(inCall);
    expect(
      watch.wait({
        ...inCall,
        connection: "disconnected",
        hasMicrophone: false,
      }),
    ).toBeNull();
    expect(watch.wait(lost)).toBeNull();
  });

  it("isn't tried again once the microphone is refused", () => {
    const watch = new CallWatch();
    watch.wait(inCall);
    watch.wait(lost);
    watch.tried();
    const refused = { ...lost, hasMicrophone: false };
    expect(watch.wait(refused)).toBeNull();
    expect(watch.wait(lost)).toBeNull();
  });

  it("isn't tried by somebody who may no longer speak", () => {
    const watch = new CallWatch();
    watch.wait(inCall);
    expect(watch.wait({ ...lost, mayTalk: false })).toBeNull();
  });

  it("is left alone when it never worked", () => {
    const watch = new CallWatch();
    watch.wait({ ...inCall, connection: "connecting" });
    expect(watch.wait(lost)).toBeNull();
  });
});
