import { beforeEach, expect, it, vi } from "vitest";
import type { SpeechEngine } from "./engine";
import { startMoveListener } from "./moveListener";

class FakeTrack extends EventTarget {
  enabled = false; // the call is muted
  muted = false;
  readyState = "live";
  copies: FakeTrack[] = [];
  stop = vi.fn();
  clone() {
    const copy = new FakeTrack();
    copy.readyState = this.readyState;
    this.copies.push(copy);
    return copy;
  }
}

class FakeContext {
  static last: FakeContext;
  sampleRate = 16000;
  currentTime = 0;
  destination = {};
  audioWorklet = { addModule: async () => {} };
  resume = async () => {};
  close = vi.fn(async () => {});
  createMediaStreamSource = () => ({ connect: () => {} });
  constructor() {
    FakeContext.last = this;
  }
}

class FakeTap {
  static all: FakeTap[] = [];
  port: { onmessage?: (event: { data: unknown }) => void } = {};
  connect = () => {};
  constructor() {
    FakeTap.all.push(this);
  }
  /** 20 ms of sound from the microphone. */
  sound = () =>
    this.port.onmessage?.({
      data: { samples: new Float32Array(320), endMs: 20 },
    });
}

function listen(mic = new FakeTrack()) {
  const engine: SpeechEngine = {
    onPiece: () => {},
    onPartial: () => {},
    feed: () => {},
    finish: async () => ({ text: "", confidence: 1 }),
    dispose: () => {},
  };
  const onFrame = vi.fn();
  const listener = startMoveListener({
    stream: { getAudioTracks: () => [mic] } as unknown as MediaStream,
    engine,
    onHeard: () => {},
    onFrame,
  });
  return { mic, copy: mic.copies[0], listener, onFrame };
}
const started = () => vi.waitFor(() => expect(FakeTap.all).toHaveLength(1));
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  FakeTap.all = [];
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("AudioWorkletNode", FakeTap);
  vi.stubGlobal("MediaStream", class {});
});

it("listens on a copy, so muting the call doesn't switch it off", async () => {
  const { mic, copy, onFrame } = listen();
  await started();
  FakeTap.all[0].sound();
  expect(onFrame).toHaveBeenCalledTimes(1);
  expect([mic.enabled, copy.enabled]).toEqual([false, true]);
});

it("can be stopped before it has started", async () => {
  const { copy, listener } = listen();
  listener.stop();
  await settle();
  expect(FakeTap.all).toHaveLength(0);
  expect(copy.stop).toHaveBeenCalled();
  expect(FakeContext.last.close).toHaveBeenCalledTimes(1);
});

it("passes on no sound once the microphone is unplugged", async () => {
  const { copy, listener } = listen();
  await started();
  copy.dispatchEvent(new Event("ended"));
  expect(FakeContext.last.close).toHaveBeenCalledTimes(1);
  listener.stop(); // and again when the page lets go of it
  expect(FakeContext.last.close).toHaveBeenCalledTimes(1);
});

it("doesn't start on a microphone that is already gone", async () => {
  const unplugged = new FakeTrack();
  unplugged.readyState = "ended";
  listen(unplugged);
  await settle();
  expect(FakeTap.all).toHaveLength(0);
});

it("passes on nothing while the system holds the microphone", async () => {
  const { copy, onFrame } = listen();
  await started();
  copy.muted = true; // it sends silence now, which nobody said
  FakeTap.all[0].sound();
  expect(onFrame).not.toHaveBeenCalled();
});
