import { expect, it } from "vitest";
import { parseCommand, type SpokenCommand } from "../speech/commands";
import {
  outcomeOf,
  recap,
  summarise,
  type Outcome,
  type TrialResult,
} from "./score";
import { PROMPTS } from "./script";

const call: SpokenCommand = { kind: "call" };
const fold: SpokenCommand = { kind: "fold" };

function result(overrides: Partial<TrialResult> = {}): TrialResult {
  return {
    version: 1,
    person: "ana",
    startedAt: "2027-01-05T19:00:00.000Z",
    device: "test",
    output: "headphones",
    languages: "English",
    prompts: Array.from({ length: 20 }, () => ({
      say: "Call",
      heard: call,
      confidence: 1,
      delayMs: 400,
    })),
    talk: { seconds: 1800, moves: [] },
    ...overrides,
  };
}
const withPrompt = (heard: SpokenCommand | null, confidence: number | null) =>
  result({
    prompts: [
      ...result().prompts.slice(1),
      { say: "Call", heard, confidence, delayMs: heard && 400 },
    ],
  });
const move = { command: fold, confidence: 1, atSecond: 200 };

it("has 30 prompts, all of them commands", () => {
  expect(PROMPTS).toHaveLength(30);
  expect(PROMPTS.filter((say) => !parseCommand(say.toLowerCase()))).toEqual([]);
});

it.each<[string, SpokenCommand | null, number | null, Outcome]>([
  ["sure and right", call, 0.95, "right"],
  ["unsure and right", call, 0.94, "asked"],
  ["sure and wrong", fold, 1, "wrong"],
  ["unsure and wrong", fold, 0.5, "missed"],
  ["nothing heard", null, null, "missed"],
])("counts %s", (_, heard, confidence, outcome) => {
  expect(outcomeOf({ say: "Call", heard, confidence, delayMs: null })).toBe(
    outcome,
  );
});

it("passes a clean trial", () => {
  const summary = summarise([result()]);
  expect(summary).toMatchObject({
    people: 1,
    understood: 1,
    medianDelayMs: 400,
    talkMinutes: 30,
    verdict: "pass",
  });
});

it("fails on a single wrong move, and names it", () => {
  const summary = summarise([withPrompt(fold, 1)]);
  expect(summary.verdict).toBe("fail");
  expect(summary.wrong).toEqual(["ana: “Call” became Fold"]);
});

it("fails below 95% understood, and at 500 ms or slower", () => {
  const missed = { say: "Call", heard: null, confidence: null, delayMs: null };
  const poor = result({
    prompts: [...result().prompts.slice(2), missed, missed],
  });
  const slow = result({
    prompts: result().prompts.map((p) => ({ ...p, delayMs: 500 })),
  });
  expect(summarise([poor]).verdict).toBe("fail");
  expect(summarise([slow]).verdict).toBe("fail");
});

it("wants more talk after one false move or too few minutes, and fails on two", () => {
  const talk = (seconds: number, moves: (typeof move)[]) =>
    result({ talk: { seconds, moves } });
  expect(summarise([talk(1799, [])]).verdict).toBe("more talk needed");
  const once = summarise([talk(1800, [move])]);
  expect(once.verdict).toBe("more talk needed");
  expect(once.falseMoves).toEqual(["ana at 3:20: Fold"]);
  expect(summarise([talk(1800, [move, move])]).verdict).toBe("fail");
});

it("can be asked again with a looser limit", () => {
  const unsure = withPrompt(call, 0.8);
  expect(summarise([unsure]).asked).toBeCloseTo(0.05);
  expect(summarise([unsure], 0.8).understood).toBe(1);
});

it("gives the reason in numbers, and never rounds a near miss up to the line", () => {
  const missed = {
    say: "Call",
    heard: null,
    confidence: null,
    delayMs: null,
  };
  const prompts = result().prompts.slice(1);
  const nineteenOfTwenty = result({ prompts: [...prompts, missed] });
  expect(summarise([nineteenOfTwenty]).reasons).toEqual([]);

  const justUnder = result({
    prompts: [...Array(4).fill(prompts).flat(), ...Array(5).fill(missed)],
  });
  expect(summarise([justUnder]).reasons).toEqual([
    "Understood first time: 93%, needs 95%",
  ]);
  expect(
    summarise([result({ talk: { seconds: 1200, moves: [move] } })]).reasons,
  ).toEqual([
    "One false move while talking: more talk shows if it was a fluke",
    "Talk: 20 minutes, needs 30",
  ]);
});

it("lists the prompts that did worst first", () => {
  const right = { say: "Fold", heard: fold, confidence: 1, delayMs: 300 };
  const asked = { say: "Call", heard: call, confidence: 0.5, delayMs: 300 };
  const summary = summarise([
    result({ prompts: [right, asked, { ...asked, confidence: 1 }] }),
  ]);
  expect(summary.byPrompt).toEqual([
    { say: "Call", right: 1, of: 2 },
    { say: "Fold", right: 1, of: 1 },
  ]);
});

it("takes the middle of the times, or between the two in the middle", () => {
  const taking = (...times: number[]) =>
    summarise([
      result({
        prompts: times.map((delayMs) => ({
          say: "Call",
          heard: call,
          confidence: 1,
          delayMs,
        })),
      }),
    ]).medianDelayMs;
  expect(taking(300, 100, 900)).toBe(300);
  expect(taking(400, 100, 300, 900)).toBe(350);
});

it("counts a stray “no” as a miss, because on its own it does nothing", () => {
  const heardFor = (say: string, kind: "cancel" | "confirm" | "fold") =>
    outcomeOf({ say, heard: { kind }, confidence: 1, delayMs: 300 });
  expect(heardFor("Call", "cancel")).toBe("missed");
  expect(heardFor("Cancel", "confirm")).toBe("wrong");
  expect(heardFor("Cancel", "fold")).toBe("wrong");
});

it("tells people how their own trial went", () => {
  const prompt = (heard: SpokenCommand | null, confidence: number | null) => ({
    say: "Call",
    heard,
    confidence,
    delayMs: null,
  });
  const mixed = result({
    prompts: [
      prompt(call, 1),
      prompt(call, 1),
      prompt(call, 0.5),
      prompt(fold, 1),
      prompt(null, null),
    ],
    talk: { seconds: 600, moves: [move] },
  });
  expect(recap(mixed)).toBe(
    "You said 5 commands. It got 2 right away, asked about 1, misheard 1 and missed 1. In 10 minutes of talk it heard 1 move that wasn’t there.",
  );
  expect(recap(result({ talk: { seconds: 45, moves: [] } }))).toContain(
    "In 45 seconds of talk it heard 0 moves that weren’t there.",
  );
});

it("leaves the commands out for somebody who only talked", () => {
  expect(recap(result({ prompts: [] }))).toBe(
    "In 30 minutes of talk it heard 0 moves that weren’t there.",
  );
});
