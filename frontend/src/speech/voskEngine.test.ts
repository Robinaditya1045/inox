import { expect, it } from "vitest";
import type { EngineText } from "./engine";
import { loadVosk } from "./voskEngine";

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
  confidences.map((conf) => ({ conf, start: 0, end: 0, word: "x" }));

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
  expect(pieces).toEqual([{ text: "eighteen [unk]", confidence: 0.6 }]);
  expect(await last).toEqual({ text: "fold", confidence: 1 });
});

it("treats an empty result as silence", async () => {
  const engine = await loadVosk([], fakeVosk("load"));
  const last = engine.finish();
  FakeRecognizer.last.reply("result", { text: "" });
  expect(await last).toEqual({ text: "", confidence: 1 });
});
