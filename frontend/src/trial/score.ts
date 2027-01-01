import {
  commandLabel,
  isMove,
  parseCommand,
  sameCommand,
  type SpokenCommand,
} from "../speech/commands";
import { SURE } from "../speech/listenerCore";
import { inWords } from "./script";

/** One person's trial, as it is stored. */
export interface TrialResult {
  version: 1;
  /** Their Inox username. */
  person: string;
  /** ISO time. With the person, it names the trial. */
  startedAt: string;
  /** The browser's own description of itself. */
  device: string;
  output: "headphones" | "speakers" | "bluetooth";
  /** What they chatted in, in their own words. */
  languages: string;
  prompts: {
    say: string;
    heard: SpokenCommand | null;
    confidence: number | null;
    delayMs: number | null;
    /** Where it is in the recording, for those who made one. */
    recorded?: { fromMs: number; toMs: number };
  }[];
  talk: {
    seconds: number;
    recordedFromMs?: number;
    /** What it took for a move, however unsure. Nobody was asked to make one. */
    moves: { command: SpokenCommand; confidence: number; atSecond: number }[];
  };
}

export type Outcome =
  /** Heard right, and sure enough to act on at once. */
  | "right"
  /** Heard right, but it would have asked first. */
  | "asked"
  /** Sure of the wrong thing: in a game, a wrong move. */
  | "wrong"
  /** Nothing heard, or nothing that would have gone through by itself. */
  | "missed";

/** What one prompt came to, if the listener acts on its own at `sureAt` and above. */
export function outcomeOf(
  prompt: TrialResult["prompts"][number],
  sureAt: number = SURE,
): Outcome {
  const expected = parseCommand(prompt.say.toLowerCase());
  if (!prompt.heard || !expected) return "missed";
  const sure = (prompt.confidence ?? 0) >= sureAt;
  if (sameCommand(prompt.heard, expected)) return sure ? "right" : "asked";
  // A "no" said to a friend does nothing while the game hasn't asked anything.
  const harmless = isMove(expected) && !isMove(prompt.heard);
  return sure && !harmless ? "wrong" : "missed";
}

/** How one person's trial went, in words for them. */
export function recap({ prompts, talk }: TrialResult): string {
  const count = (outcome: Outcome) =>
    prompts.filter((prompt) => outcomeOf(prompt) === outcome).length;
  const strays = talk.moves.length;
  const commands = [
    `You said ${prompts.length} commands.`,
    `It got ${count("right")} right away, asked about ${count("asked")}, misheard ${count("wrong")} and missed ${count("missed")}.`,
  ];
  return [
    ...(prompts.length > 0 ? commands : []),
    `In ${inWords(talk.seconds)} of talk it heard ${strays} ${strays === 1 ? "move that wasn’t" : "moves that weren’t"} there.`,
  ].join(" ");
}

/** What the trial has to reach before poker is built on it. */
const PASS = {
  understood: 0.95,
  belowDelayMs: 500,
  talkMinutes: 30,
} as const;

export interface TrialSummary {
  people: number;
  /** Share heard right at once, 0 to 1. */
  understood: number;
  /** Share heard right, but only after asking. */
  asked: number;
  /** "ana: “Call” became Fold" */
  wrong: string[];
  /** From the last sound to "Heard", over the prompts heard right at once. */
  medianDelayMs: number | null;
  talkMinutes: number;
  /** "ana at 3:20: Fold" */
  falseMoves: string[];
  /** How each prompt did, weakest first. */
  byPrompt: { say: string; right: number; of: number }[];
  verdict: "pass" | "more talk needed" | "fail";
  /** One sentence for each thing that stands between this and a pass. */
  reasons: string[];
}

/** Adds up everyone's trials, as if the listener acted on its own at `sureAt`. */
export function summarise(
  results: TrialResult[],
  sureAt: number = SURE,
): TrialSummary {
  const prompts = results.flatMap(({ person, prompts }) =>
    prompts.map((prompt) => ({
      ...prompt,
      person,
      outcome: outcomeOf(prompt, sureAt),
    })),
  );
  const share = (outcome: Outcome) =>
    prompts.filter((p) => p.outcome === outcome).length /
    Math.max(1, prompts.length);

  const understood = share("right");
  const wrong = prompts.flatMap((p) =>
    p.outcome === "wrong" && p.heard
      ? [`${p.person}: “${p.say}” became ${commandLabel(p.heard)}`]
      : [],
  );
  const medianDelayMs = median(
    prompts.flatMap((p) =>
      p.outcome === "right" && p.delayMs !== null ? [p.delayMs] : [],
    ),
  );
  const talkMinutes =
    results.reduce((sum, { talk }) => sum + talk.seconds, 0) / 60;
  const falseMoves = results.flatMap(({ person, talk }) =>
    talk.moves
      .filter((move) => move.confidence >= sureAt)
      .map(
        (move) =>
          `${person} at ${clock(move.atSecond)}: ${commandLabel(move.command)}`,
      ),
  );

  const failures: string[] = [];
  if (understood < PASS.understood) {
    failures.push(
      `Understood first time: ${percent(understood)}, needs ${percent(PASS.understood)}`,
    );
  }
  if (wrong.length > 0) {
    failures.push(`Wrong moves: ${wrong.length}, needs none`);
  }
  if (medianDelayMs === null || medianDelayMs >= PASS.belowDelayMs) {
    failures.push(
      `Time to “Heard”: ${medianDelayMs === null ? "nothing was heard" : `${Math.round(medianDelayMs)} ms`}, needs under ${PASS.belowDelayMs} ms`,
    );
  }
  if (falseMoves.length > 1) {
    failures.push(
      `False moves while talking: ${falseMoves.length}, needs none`,
    );
  }

  const doubts: string[] = [];
  if (falseMoves.length === 1) {
    doubts.push(
      "One false move while talking: more talk shows if it was a fluke",
    );
  }
  if (talkMinutes < PASS.talkMinutes) {
    doubts.push(
      `Talk: ${Math.floor(talkMinutes)} minutes, needs ${PASS.talkMinutes}`,
    );
  }

  return {
    people: results.length,
    understood,
    asked: share("asked"),
    wrong,
    medianDelayMs,
    talkMinutes,
    falseMoves,
    byPrompt: byPrompt(prompts),
    verdict:
      failures.length > 0
        ? "fail"
        : doubts.length > 0
          ? "more talk needed"
          : "pass",
    reasons: [...failures, ...doubts],
  };
}

function byPrompt(
  prompts: { say: string; outcome: Outcome }[],
): TrialSummary["byPrompt"] {
  const tally = new Map<string, { say: string; right: number; of: number }>();
  for (const { say, outcome } of prompts) {
    const row = tally.get(say) ?? { say, right: 0, of: 0 };
    row.of += 1;
    if (outcome === "right") row.right += 1;
    tally.set(say, row);
  }
  return [...tally.values()].sort((a, b) => a.right / a.of - b.right / b.of);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return (sorted[Math.ceil(middle) - 1] + sorted[Math.floor(middle)]) / 2;
}

/** 3:20 */
export function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function percent(share: number): string {
  // Rounded down, so 94.9% never reads as the 95% it missed.
  return `${Math.floor(share * 100 + 1e-9)}%`;
}
