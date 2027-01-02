import { expect, it } from "vitest";
import { ListenerCore } from "../speech/listenerCore";
import { heardIn } from "./heard";
import { summarise } from "./score";
import { TrialRun } from "./trialRun";

/** Says each line (0.4 s long) at its time in ms, through the real listener and the real trial. */
async function play(lines: { at: number; text: string }[], untilMs: number) {
  const run = new TrialRun(
    {
      person: "ana",
      startedAt: "2027-01-05T19:00:00.000Z",
      device: "",
      output: "headphones",
      languages: "",
    },
    60,
  );
  let now = 0;
  const core = new ListenerCore(
    {
      onPiece: () => {},
      onPartial: () => {},
      feed: () => {},
      dispose: () => {},
      finish: async () => ({
        text: lines.filter((l) => l.at < now).at(-1)!.text,
        confidence: 1,
      }),
    },
    {
      onUtterance: (said) => {
        const delayMs = now - said.spokeUntilMs;
        const heard = heardIn({ ...said, delayMs, beganAt: said.spokeFromMs });
        if (heard) run.heard(heard, now);
      },
    },
  );
  for (now = 10; now <= untilMs; now += 10) {
    const loud = lines.some((l) => now > l.at && now <= l.at + 400);
    if (now % 20 === 0)
      core.push({
        samples: new Float32Array(320),
        rms: loud ? 0.2 : 0.002,
        atMs: now,
      });
    if (now % 250 === 0) run.tick(now, true);
    for (let i = 0; i < 4; i += 1) await null;
  }
  return run;
}

it("doesn't take a command said again after “Didn’t catch that” for the next prompt", async () => {
  // Nothing for 8 s, so "Didn't catch that" shows at 8.25 s. They say it again 0.9 s later.
  const run = await play([{ at: 9150, text: "call" }], 10_500);
  expect(summarise([run.result()]).wrong).toEqual([]);
});

it("doesn't let a “no” to a friend use up a prompt", async () => {
  const run = await play(
    [
      { at: 1000, text: "no" },
      { at: 2500, text: "call" },
    ],
    3500,
  );
  expect(run.result().prompts).toMatchObject([
    { say: "Call", heard: { kind: "call" } },
  ]);
});

it("doesn't count the last prompt said again as a move in the talk", async () => {
  // All 30 are missed: the last message shows at 30 × 9.25 s less a second or so.
  const over = 30 * 9250;
  const run = await play([{ at: over - 300, text: "call" }], over + 2000);
  expect(run.view).toMatchObject({ step: "talk", moves: 0 });
});

it("takes a quick answer to a new prompt", async () => {
  // It came up at 9.5 s, and half a second is as fast as people read.
  const run = await play(
    [{ at: 10_000, text: "raise to two hundred" }],
    12_000,
  );
  expect(run.result().prompts[1]).toMatchObject({
    heard: { kind: "raise-to", amount: 200 },
  });
});

it("still counts a certain mistake on the prompt after a miss", async () => {
  // "Raise to two hundred" came up at 9.5 s. They read it out, and the listener is sure it was "call".
  const run = await play([{ at: 10_500, text: "call" }], 12_000);
  expect(summarise([run.result()]).wrong).toHaveLength(1);
});
