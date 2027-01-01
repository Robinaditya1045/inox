import { expect, it } from "vitest";
import type { EngineText, SpeechEngine } from "./engine";
import { ListenerCore, type Heard } from "./listenerCore";

class FakeEngine implements SpeechEngine {
  fed = 0;
  onPiece: (piece: EngineText) => void = () => {};
  onPartial: (text: string) => void = () => {};
  finishes: ((text: EngineText) => void)[] = [];
  feed() {
    this.fed += 1;
  }
  finish() {
    return new Promise<EngineText>((resolve) => this.finishes.push(resolve));
  }
  dispose() {}
}
const QUIET = 0.002;
const LOUD = 0.2;
const tick = () => new Promise((resolve) => setTimeout(resolve));

function setup() {
  const engine = new FakeEngine();
  const heard: Heard[] = [];
  const core = new ListenerCore(engine, (h) => heard.push(h));
  let t = 0;
  const play = (frames: number, rms: number) => {
    for (let i = 0; i < frames; i += 1) {
      t += 20;
      core.push({ samples: new Float32Array(320), rms, atMs: t });
    }
    return t;
  };
  play(50, QUIET);
  return { engine, heard, play };
}

it("ends a complete command 250 ms after the last sound", async () => {
  const { engine, heard, play } = setup();
  const end = play(20, LOUD);
  engine.onPartial("call");
  play(12, QUIET);
  expect(engine.finishes).toHaveLength(0);
  play(1, QUIET);
  expect(engine.finishes).toHaveLength(1);
  engine.finishes[0]({ text: "call", confidence: 1 });
  await tick();
  expect(heard).toEqual([
    {
      command: { kind: "call" },
      confidence: 1,
      spokeFromMs: 1020,
      spokeUntilMs: end,
    },
  ]);
});

it("waits 500 ms when an amount might go on", () => {
  const { engine, play } = setup();
  play(20, LOUD);
  engine.onPartial("raise to two hundred");
  play(24, QUIET);
  expect(engine.finishes).toHaveLength(0);
  play(1, QUIET);
  expect(engine.finishes).toHaveLength(1);
});

it("joins the pieces the engine cut, so “…going to fold” is not a fold", async () => {
  const { engine, heard, play } = setup();
  play(60, LOUD);
  engine.onPiece({ text: "eighteen [unk]", confidence: 0.6 });
  play(20, LOUD);
  play(25, QUIET);
  engine.finishes[0]({ text: "fold", confidence: 1 });
  await tick();
  expect(heard).toEqual([]);
});

it("passes on the least sure word of all the pieces", async () => {
  const { engine, heard, play } = setup();
  play(20, LOUD);
  engine.onPiece({ text: "raise to", confidence: 0.7 });
  play(25, QUIET);
  engine.finishes[0]({ text: "two hundred", confidence: 1 });
  await tick();
  expect(heard[0]).toMatchObject({
    command: { kind: "raise-to", amount: 200 },
    confidence: 0.7,
  });
});

it("gives the engine the 300 ms before the first sound", () => {
  const { engine, play } = setup();
  play(20, LOUD);
  expect(engine.fed).toBe(15 + 20);
});

it("gives up on a stretch longer than 6 seconds and hears the next command", async () => {
  const { engine, heard, play } = setup();
  play(400, LOUD);
  expect(engine.fed).toBeLessThanOrEqual(15 + 300);
  play(25, QUIET);
  engine.finishes[0]({ text: "fold", confidence: 1 });
  await tick();
  expect(heard).toEqual([]);
  play(20, LOUD);
  engine.onPartial("check");
  play(13, QUIET);
  engine.finishes[1]({ text: "check", confidence: 1 });
  await tick();
  expect(heard).toHaveLength(1);
});

it("keeps two commands apart when the second starts before the first is worked out", async () => {
  const { engine, heard, play } = setup();
  play(20, LOUD);
  engine.onPartial("call");
  play(13, QUIET);
  play(20, LOUD); // the first finish() is still pending
  engine.onPiece({ text: "call", confidence: 1 }); // a late piece of the first
  engine.finishes[0]({ text: "", confidence: 1 });
  await tick();
  engine.onPartial("fold");
  play(13, QUIET);
  engine.finishes[1]({ text: "fold", confidence: 1 });
  await tick();
  expect(heard.map((h) => h.command.kind)).toEqual(["call", "fold"]);
});
