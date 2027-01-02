import { beforeEach, expect, it, vi } from "vitest";
import type { EngineText, SpeechEngine } from "./engine";
import { startMoveListener, type TimedUtterance } from "./moveListener";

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
  sound = (volume = 0, endMs = 20) =>
    this.port.onmessage?.({
      data: { samples: new Float32Array(320).fill(volume), endMs },
    });
}

const answering = (text: string) => ({
  onPiece: () => {},
  onPartial: () => {},
  feed: vi.fn(),
  finish: vi.fn(async (): Promise<EngineText> => ({ text, confidence: 1 })),
  dispose: () => {},
});

function listen(mic = new FakeTrack(), engine: SpeechEngine = answering("")) {
  const onFrame = vi.fn();
  const heard: TimedUtterance[] = [];
  const listener = startMoveListener({
    stream: { getAudioTracks: () => [mic] } as unknown as MediaStream,
    engine,
    onUtterance: (said) => heard.push(said),
    onFrame,
  });
  return { mic, copy: mic.copies[0], listener, onFrame, heard };
}
const started = () => vi.waitFor(() => expect(FakeTap.all).toHaveLength(1));
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  vi.restoreAllMocks();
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

/** Quiet, 400 ms of speech, quiet: until `endMs` on the audio clock. */
function speak(endMs: number) {
  for (let t = 20; t <= endMs; t += 20) {
    FakeContext.last.currentTime = t / 1000;
    FakeTap.all[0].sound(t > 1000 && t <= 1400 ? 0.2 : 0.002, t);
  }
}

it("says how long ago something was said", async () => {
  const { heard } = listen(new FakeTrack(), answering("call"));
  await started();
  vi.spyOn(performance, "now").mockReturnValue(50_000);
  speak(1900);
  await settle();
  expect(heard).toHaveLength(1);
  expect(heard[0].delayMs).toBeCloseTo(500);
  // It began at 1020 on the audio clock, and it is 1900 now.
  expect(heard[0].beganAt).toBeCloseTo(50_000 - 880);
});

it("can be told what to listen for before it has started", async () => {
  const { listener, heard } = listen(new FakeTrack(), answering("call"));
  listener.use(answering("fold"));
  await started();
  speak(1900);
  await settle();
  expect(heard.map(({ text }) => text)).toEqual(["fold"]);
});

it("says nothing any more once it is stopped", async () => {
  const { listener, heard } = listen(new FakeTrack(), answering("call"));
  await started();
  speak(1900); // and the answer is on its way
  listener.stop();
  await settle();
  expect(heard).toEqual([]);
});
