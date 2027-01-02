import { expect, it } from "vitest";
import type { EngineText, SpeechEngine } from "./engine";
import { ListenerCore, type Utterance } from "./listenerCore";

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
const sure = (text: string): EngineText => ({ text, confidence: 1 });

function setup(engine: FakeEngine | null = new FakeEngine()) {
  const heard: Utterance[] = [];
  const speaking: boolean[] = [];
  const partials: string[] = [];
  const core = new ListenerCore(engine, {
    onUtterance: (u) => heard.push(u),
    onSpeaking: (is) => speaking.push(is),
    onPartial: (text) => partials.push(text),
  });
  let t = 0;
  const play = (frames: number, rms: number) => {
    for (let i = 0; i < frames; i += 1) {
      t += 20;
      core.push({ samples: new Float32Array(320), rms, atMs: t });
    }
    return t;
  };
  play(50, QUIET);
  return { core, engine: engine!, heard, speaking, partials, play };
}

it("ends a complete command 250 ms after the last sound", async () => {
  const { engine, heard, play } = setup();
  const end = play(20, LOUD);
  engine.onPartial("call");
  play(12, QUIET);
  expect(engine.finishes).toHaveLength(0);
  play(1, QUIET);
  expect(engine.finishes).toHaveLength(1);
  const words = [{ word: "call", confidence: 0.9, seconds: 0.3 }];
  engine.finishes[0]({ text: "call", confidence: 0.9, words });
  await tick();
  expect(heard).toEqual([
    {
      text: "call",
      words,
      confidence: 0.9,
      spokeFromMs: 1020,
      spokeUntilMs: end,
      tooLong: false,
    },
  ]);
});

it.each(["raise to two hundred", "two fifty"])(
  "waits 500 ms after “%s”, which might go on",
  (partial) => {
    const { engine, play } = setup();
    play(20, LOUD);
    engine.onPartial(partial);
    play(24, QUIET);
    expect(engine.finishes).toHaveLength(0);
    play(1, QUIET);
    expect(engine.finishes).toHaveLength(1);
  },
);

it("joins the pieces the engine cut, so “…going to fold” is not a fold", async () => {
  const { engine, heard, play } = setup();
  play(60, LOUD);
  engine.onPiece({ text: "eighteen [unk]", confidence: 0.6 });
  play(20, LOUD);
  play(25, QUIET);
  engine.finishes[0](sure("fold"));
  await tick();
  // The least sure word of all the pieces counts.
  expect(heard[0]).toMatchObject({
    text: "eighteen [unk] fold",
    confidence: 0.6,
  });
});

it("tells of speech it made nothing of", async () => {
  const { engine, heard, play } = setup();
  play(20, LOUD);
  play(25, QUIET);
  engine.finishes[0](sure(""));
  await tick();
  expect(heard[0]).toMatchObject({ text: "", words: [], tooLong: false });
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
  engine.finishes[0](sure("fold"));
  await tick();
  expect(heard[0].tooLong).toBe(true);
  play(20, LOUD);
  engine.onPartial("check");
  play(13, QUIET);
  engine.finishes[1](sure("check"));
  await tick();
  expect(heard[1]).toMatchObject({ text: "check", tooLong: false });
});

it("keeps two commands apart when the second starts before the first is worked out", async () => {
  const { engine, heard, play } = setup();
  play(20, LOUD);
  engine.onPartial("call");
  play(13, QUIET);
  play(20, LOUD); // the first finish() is still pending
  engine.onPiece(sure("call")); // a late piece of the first
  engine.finishes[0](sure(""));
  await tick();
  engine.onPartial("fold");
  play(13, QUIET);
  engine.finishes[1](sure("fold"));
  await tick();
  expect(heard.map(({ text }) => text)).toEqual(["call", "fold"]);
});

it("says when somebody starts and stops speaking, and what it has so far", () => {
  const { engine, speaking, partials, play } = setup();
  play(20, LOUD);
  expect(speaking).toEqual([true]);
  engine.onPartial("raise");
  play(25, QUIET);
  expect(speaking).toEqual([true, false]);
  expect(partials).toEqual(["raise"]);
});

it("only notices speech while there is no engine for it", async () => {
  const { heard, speaking, play } = setup(null);
  play(20, LOUD);
  play(25, QUIET);
  await tick();
  expect(speaking).toEqual([true, false]);
  expect(heard).toEqual([]);
});

it("gives an engine speech from its start, if that was only just now", async () => {
  const { core, heard, play } = setup(null);
  play(14, LOUD); // my turn begins 280 ms into my "call"
  const engine = new FakeEngine();
  core.use(engine);
  play(6, LOUD);
  expect(engine.fed).toBeGreaterThanOrEqual(20);
  engine.onPartial("call");
  play(13, QUIET);
  engine.finishes[0](sure("call"));
  await tick();
  expect(heard.map(({ text }) => text)).toEqual(["call"]);
});

it("gives an engine nothing of what began long before it", async () => {
  const { core, heard, play } = setup(null);
  play(40, LOUD);
  const engine = new FakeEngine();
  core.use(engine);
  play(20, LOUD);
  play(25, QUIET);
  expect(engine.fed).toBe(0);
  play(20, LOUD); // after a pause, it is a new sentence
  play(25, QUIET);
  engine.finishes[0](sure("fold"));
  await tick();
  expect(heard.map(({ text }) => text)).toEqual(["fold"]);
});

it("lets an engine finish what it has begun when another takes over", async () => {
  const { core, engine, heard, play } = setup();
  play(20, LOUD);
  const next = new FakeEngine();
  core.use(next);
  play(5, LOUD);
  expect(next.fed).toBe(0);
  engine.onPartial("call");
  play(13, QUIET);
  next.onPiece(sure("nothing of its own"));
  engine.finishes[0](sure("call"));
  await tick();
  expect(heard.map(({ text }) => text)).toEqual(["call"]);
});

it("forgets what is being said when it starts over", async () => {
  const { core, engine, heard, speaking, play } = setup();
  play(20, LOUD);
  engine.onPartial("your turn");
  core.restart();
  expect(speaking).toEqual([true, false]);
  play(20, LOUD);
  engine.onPiece(sure("your turn")); // still about the first
  engine.finishes[0](sure(""));
  await tick();
  engine.onPartial("call");
  play(13, QUIET);
  engine.finishes[1](sure("call"));
  await tick();
  expect(heard.map(({ text }) => text)).toEqual(["call"]);
});
