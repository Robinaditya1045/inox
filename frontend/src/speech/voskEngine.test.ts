import { afterEach, expect, it, vi } from "vitest";
import type { EngineText } from "./engine";
import { loadSpeechModel, loadVosk, NoSpaceError } from "./voskEngine";

afterEach(() => vi.unstubAllGlobals());

class FakeRecognizer extends EventTarget {
  static last: FakeRecognizer;
  words = false;
  rate: number;
  grammar: string;
  constructor(rate: number, grammar: string) {
    super();
    this.rate = rate;
    this.grammar = grammar;
    FakeRecognizer.last = this;
  }
  on(event: string, listener: (message: unknown) => void) {
    this.addEventListener(event, (e) => listener((e as CustomEvent).detail));
  }
  setWords(on: boolean) {
    this.words = on;
  }
  acceptWaveformFloat() {}
  retrieveFinalResult() {}
  remove() {}
  reply(event: string, result: object) {
    this.dispatchEvent(new CustomEvent(event, { detail: { event, result } }));
  }
}
const words = (...confidences: number[]) =>
  confidences.map((conf) => ({ conf, start: 1, end: 1.25, word: "x" }));
const spoken = (...confidences: number[]) =>
  confidences.map((confidence) => ({ word: "x", confidence, seconds: 0.25 }));

function fakeVosk(outcome: "load" | "error") {
  class Model extends EventTarget {
    KaldiRecognizer = FakeRecognizer;
    on(event: string, listener: (message: unknown) => void) {
      this.addEventListener(event, () =>
        listener({ event, result: true, error: "404" }),
      );
      if (event === outcome)
        queueMicrotask(() => this.dispatchEvent(new Event(event)));
    }
    terminate() {}
  }
  return { Model } as never;
}

it("sets the recogniser up for 16 kHz, our phrases and word confidences", async () => {
  await loadVosk(["call", "[unk]"], fakeVosk("load"));
  expect(FakeRecognizer.last.rate).toBe(16000);
  expect(JSON.parse(FakeRecognizer.last.grammar)).toEqual(["call", "[unk]"]);
  expect(FakeRecognizer.last.words).toBe(true);
});

it("fails when the model can't be downloaded, instead of waiting for ever", async () => {
  await expect(loadVosk([], fakeVosk("error"))).rejects.toThrow(
    "The listener didn't load",
  );
});

it("gives finish() its own reply, not a piece that was cut off before it", async () => {
  const engine = await loadVosk([], fakeVosk("load"));
  const pieces: EngineText[] = [];
  engine.onPiece = (piece) => pieces.push(piece);
  engine.feed(new Float32Array(320));
  engine.feed(new Float32Array(320));
  const last = engine.finish();
  const rec = FakeRecognizer.last;
  rec.reply("partialresult", { partial: "eighteen" });
  rec.reply("result", { text: "eighteen [unk]", result: words(0.6, 0.9) });
  rec.reply("result", { text: "fold", result: words(1) });
  expect(pieces).toEqual([
    { text: "eighteen [unk]", confidence: 0.6, words: spoken(0.6, 0.9) },
  ]);
  expect(await last).toEqual({
    text: "fold",
    confidence: 1,
    words: spoken(1),
  });
});

it("treats an empty result as silence", async () => {
  const engine = await loadVosk([], fakeVosk("load"));
  const last = engine.finish();
  FakeRecognizer.last.reply("result", { text: "" });
  expect(await last).toEqual({ text: "", confidence: 1, words: [] });
});

it("listens for several lists with one model, each with answers of its own", async () => {
  const model = await loadSpeechModel(fakeVosk("load"));
  const turn = model.listenFor(["call"]);
  const first = FakeRecognizer.last;
  const amount = model.listenFor(["two fifty"]);
  const second = FakeRecognizer.last;
  expect([first, second].map((r) => JSON.parse(r.grammar))).toEqual([
    ["call"],
    ["two fifty"],
  ]);
  const said = [turn.finish(), amount.finish()];
  second.reply("result", { text: "two fifty", result: words(1, 1) });
  first.reply("result", { text: "call", result: words(1) });
  expect((await Promise.all(said)).map((s) => s.text)).toEqual([
    "call",
    "two fifty",
  ]);
});

/** A browser with this much room. Like Chrome, it claims 10 GB whatever the truth is. */
function browserWith({ free, usage = 0 }: { free: number; usage?: number }) {
  const estimate = async () => ({ quota: 10 * 2 ** 30, usage });
  const put = vi.fn(async (_: string, response: Response) => {
    const { size } = await response.blob();
    if (size > free) throw new DOMException("Full", "QuotaExceededError");
  });
  const removeEntry = vi.fn(async () => true);
  const remove = vi.fn(async () => true);
  vi.stubGlobal("navigator", { storage: { estimate } });
  vi.stubGlobal("caches", {
    open: async () => ({ put, delete: removeEntry }),
    delete: remove,
  });
  return { put, removeEntry, remove };
}

it("says so when the device has no room for the model", async () => {
  const { remove } = browserWith({ free: 60e6 });
  await expect(loadVosk([], fakeVosk("load"))).rejects.toThrow(NoSpaceError);
  expect(remove).toHaveBeenCalled();
});

it("leaves nothing behind after looking for room", async () => {
  const { put, removeEntry, remove } = browserWith({ free: 100e6 });
  await expect(loadVosk([], fakeVosk("load"))).resolves.toBeDefined();
  expect(put).toHaveBeenCalledOnce();
  expect(removeEntry).toHaveBeenCalledWith("/");
  expect(remove).toHaveBeenCalledOnce();
});

it("needs no more room once it has the model", async () => {
  const { put } = browserWith({ free: 0, usage: 45e6 });
  await expect(loadVosk([], fakeVosk("load"))).resolves.toBeDefined();
  expect(put).not.toHaveBeenCalled();
});

it("loads anyway where it can't look", async () => {
  vi.stubGlobal("caches", {
    open: () => Promise.reject(new DOMException("No", "SecurityError")),
    delete: () => Promise.reject(new DOMException("No", "SecurityError")),
  });
  await expect(loadVosk([], fakeVosk("load"))).resolves.toBeDefined();
});
