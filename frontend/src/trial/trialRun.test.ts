import { expect, it } from "vitest";
import type { TimedHeard } from "../speech/moveListener";
import { TOPICS } from "./script";
import { TrialRun } from "./trialRun";

const about = {
  person: "ana",
  startedAt: "2027-01-05T19:00:00.000Z",
  device: "test",
  output: "headphones" as const,
  languages: "English",
};
const heardAs = (
  kind: "call" | "fold" | "cancel",
  confidence = 1,
): TimedHeard => ({
  command: { kind },
  confidence,
  spokeFromMs: 0,
  spokeUntilMs: 300,
  delayMs: 100,
});
function start(
  talkSeconds = 600,
  options: ConstructorParameters<typeof TrialRun>[2] = {},
) {
  const run = new TrialRun(about, talkSeconds, options);
  let now = 0;
  const pass = (seconds: number, listening = true) => {
    for (let i = 0; i < seconds * 4; i += 1) run.tick((now += 250), listening);
  };
  pass(1);
  const hear = (...said: Parameters<typeof heardAs>) =>
    run.heard(heardAs(...said), now);
  return { run, pass, hear };
}

it("shows what it heard for 1.2 seconds, then moves on", () => {
  const { run, pass, hear } = start();
  hear("call");
  expect(run.view).toMatchObject({
    index: 0,
    last: { outcome: "right", heard: "Call" },
  });
  pass(1.5);
  expect(run.view).toMatchObject({
    index: 1,
    say: "Raise to two hundred",
    last: null,
  });
});

it("counts a prompt as missed after 8 seconds of listening", () => {
  const { run, pass } = start();
  pass(7);
  expect(run.view).toMatchObject({ index: 0, last: null });
  pass(0.5);
  expect(run.view).toMatchObject({
    index: 0,
    last: { outcome: "missed", heard: null },
  });
});

it("stands still while the call, the microphone or the page is gone", () => {
  const { run, pass } = start();
  pass(60, false);
  expect(run.view).toMatchObject({ index: 0, last: null });
});

it("doesn't count an extra word said between two prompts", () => {
  const { run, pass, hear } = start();
  hear("call");
  hear("fold");
  pass(1.5);
  expect(run.view).toMatchObject({ index: 1, last: null });
  expect(run.result().prompts[0].heard).toEqual({ kind: "call" });
});

it("collects moves during the talk and ends after the time spent listening", () => {
  const { run, pass, hear } = start(60);
  for (let i = 0; i < 30; i += 1) {
    hear("call");
    pass(2);
  }
  expect(run.view).toMatchObject({ step: "talk", secondsLeft: 60, moves: 0 });
  pass(20);
  hear("fold", 0.7);
  pass(30, false);
  expect(run.view).toMatchObject({ step: "talk", secondsLeft: 40, moves: 1 });
  pass(40);
  expect(run.view).toEqual({ step: "done" });
  expect(run.result().talk).toEqual({
    seconds: 60,
    moves: [{ command: { kind: "fold" }, confidence: 0.7, atSecond: 20 }],
  });
});

it("doesn't count the time the phone was asleep", () => {
  const { run, pass } = start();
  pass(1);
  run.tick(600_000, true); // the first tick after ten minutes without any
  expect(run.view).toMatchObject({ index: 0, last: null });
  run.tick(600_250, true);
  expect(run.view).toMatchObject({ index: 0, last: null });
});

it("takes nothing said while it is paused", () => {
  const { run, pass, hear } = start();
  pass(0.25, false);
  hear("call");
  expect(run.view).toMatchObject({ index: 0, last: null });
  pass(0.25);
  hear("call");
  expect(run.view).toMatchObject({ last: { outcome: "right" } });
});

it("tells the page when something changed, and only then", () => {
  const { run, pass, hear } = start();
  let changes = 0;
  const stop = run.subscribe(() => (changes += 1));
  pass(2);
  expect(changes).toBe(0);
  hear("call");
  expect(changes).toBe(1);
  stop();
  pass(2);
  expect(changes).toBe(1);
});

it("leaves out “no” and “wait” while people talk", () => {
  const { run, pass, hear } = start(60);
  for (let i = 0; i < 30; i += 1) {
    hear("call");
    pass(2);
  }
  hear("cancel");
  expect(run.view).toMatchObject({ step: "talk", moves: 0 });
  expect(run.result().talk.moves).toEqual([]);
});

it("moves through all the topics while people talk", () => {
  const { run, pass, hear } = start(80);
  for (let i = 0; i < 30; i += 1) {
    hear("call");
    pass(2);
  }
  const shown = new Set<string>();
  for (let i = 0; i < 40; i += 1) {
    if (run.view.step === "talk") shown.add(run.view.topic);
    pass(2);
  }
  expect([...shown]).toEqual(TOPICS);
});

it("takes an answer begun in time, even when the time ran out meanwhile", () => {
  const { run, pass } = start();
  pass(7); // almost out of time
  const began = 7750;
  pass(0.5);
  expect(run.view).toMatchObject({ last: { outcome: "missed" } });
  const late = { ...heardAs("call"), spokeFromMs: began, spokeUntilMs: 8500 };
  run.heard({ ...late, delayMs: 400 }, 8900);
  expect(run.view).toMatchObject({ index: 0, last: { outcome: "right" } });
  expect(run.result().prompts).toMatchObject([{ heard: { kind: "call" } }]);
});

it("keeps what was said in time apart from the next prompt", () => {
  const { run, pass } = start();
  pass(8.75); // missed at 8 s, and "Raise to two hundred" is up since 9.5 s
  const late = { ...heardAs("call"), spokeFromMs: 7900, spokeUntilMs: 9600 };
  run.heard({ ...late, delayMs: 200 }, 9800);
  expect(run.view).toMatchObject({ index: 1, last: null });
  expect(run.result().prompts).toMatchObject([{ heard: { kind: "call" } }]);
});

it("goes straight to the talk when nobody needs the prompts again", () => {
  const { run, pass } = start(60, { withPrompts: false });
  expect(run.view).toMatchObject({ step: "talk", secondsLeft: 60 });
  pass(61);
  expect(run.view).toEqual({ step: "done" });
  expect(run.result()).toMatchObject({ prompts: [], talk: { seconds: 60 } });
});

it("says where in the recording each prompt and the talk are", () => {
  let recordedMs = 0;
  const { run, pass, hear } = start(60, { recordedMs: () => recordedMs });
  recordedMs = 900;
  hear("call");
  recordedMs = 2100;
  pass(1.5);
  recordedMs = 10_100;
  pass(8);
  expect(run.result().prompts.map((prompt) => prompt.recorded)).toEqual([
    { fromMs: 0, toMs: 900 },
    { fromMs: 2100, toMs: 10_100 },
  ]);
  for (let i = 0; i < 28; i += 1) {
    pass(2);
    hear("call");
  }
  recordedMs = 99_000;
  pass(2);
  expect(run.result().talk.recordedFromMs).toBe(99_000);
});

it("says nothing about a recording there isn't", () => {
  const { run, hear } = start();
  hear("call");
  expect(run.result().prompts[0]).not.toHaveProperty("recorded");
  expect(run.result().talk).not.toHaveProperty("recordedFromMs");
});
