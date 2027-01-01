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
  spokeUntilMs: 0,
  delayMs: 400,
});
function start(talkSeconds = 600) {
  const run = new TrialRun(about, talkSeconds);
  let now = 0;
  const pass = (seconds: number, listening = true) => {
    for (let i = 0; i < seconds * 4; i += 1) run.tick((now += 250), listening);
  };
  pass(0.25);
  return { run, pass };
}

it("shows what it heard for 1.2 seconds, then moves on", () => {
  const { run, pass } = start();
  run.heard(heardAs("call"));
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
  pass(1.5);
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
  const { run, pass } = start();
  run.heard(heardAs("call"));
  run.heard(heardAs("fold"));
  pass(1.5);
  expect(run.view).toMatchObject({ index: 1, last: null });
  expect(run.result().prompts[0].heard).toEqual({ kind: "call" });
});

it("collects moves during the talk and ends after the time spent listening", () => {
  const { run, pass } = start(60);
  for (let i = 0; i < 30; i += 1) {
    run.heard(heardAs("call"));
    pass(1.5);
  }
  expect(run.view).toMatchObject({ step: "talk", secondsLeft: 60, moves: 0 });
  pass(20);
  run.heard(heardAs("fold", 0.7));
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
  const { run, pass } = start();
  pass(0.25, false);
  run.heard(heardAs("call"));
  expect(run.view).toMatchObject({ index: 0, last: null });
  pass(0.25);
  run.heard(heardAs("call"));
  expect(run.view).toMatchObject({ last: { outcome: "right" } });
});

it("tells the page when something changed, and only then", () => {
  const { run, pass } = start();
  let changes = 0;
  const stop = run.subscribe(() => (changes += 1));
  pass(2);
  expect(changes).toBe(0);
  run.heard(heardAs("call"));
  expect(changes).toBe(1);
  stop();
  pass(2);
  expect(changes).toBe(1);
});

it("leaves out “no” and “wait” while people talk", () => {
  const { run, pass } = start(60);
  for (let i = 0; i < 30; i += 1) {
    run.heard(heardAs("call"));
    pass(1.5);
  }
  run.heard(heardAs("cancel"));
  expect(run.view).toMatchObject({ step: "talk", moves: 0 });
  expect(run.result().talk.moves).toEqual([]);
});

it("moves through all the topics while people talk", () => {
  const { run, pass } = start(80);
  for (let i = 0; i < 30; i += 1) {
    run.heard(heardAs("call"));
    pass(1.5);
  }
  const shown = new Set<string>();
  for (let i = 0; i < 40; i += 1) {
    if (run.view.step === "talk") shown.add(run.view.topic);
    pass(2);
  }
  expect([...shown]).toEqual(TOPICS);
});
