import {
  commandLabel,
  isMove,
  parseCommand,
  type SpokenCommand,
} from "../speech/commands";
import type { TimedHeard } from "../speech/moveListener";
import { outcomeOf, type Outcome, type TrialResult } from "./score";
import { PROMPTS, TOPICS } from "./script";

/** How long what it heard stays on screen before the next prompt. */
const SHOWN_MS = 1200;
/** How long a prompt waits to be said. */
const WAIT_MS = 8000;
/** Nobody has read a new prompt and begun to say it any sooner. */
const READ_MS = 300;
/** The most one tick can add, so a phone waking up doesn't count its sleep. */
const LONGEST_TICK_MS = 1000;

export type TrialView =
  | {
      step: "say";
      /** From 0. */
      index: number;
      say: string;
      last: { outcome: Outcome; heard: string | null } | null;
    }
  | { step: "talk"; secondsLeft: number; topic: string; moves: number }
  | { step: "done" };

type SayView = Extract<TrialView, { step: "say" }>;

type About = Pick<
  TrialResult,
  "person" | "startedAt" | "device" | "output" | "languages"
>;

interface Options {
  /** False for a second chat, when nobody needs the prompts again. */
  withPrompts?: boolean;
  /** How long the recording is so far, for people who make one. */
  recordedMs?: () => number;
}

/**
 * One person's trial: 30 prompts, then a talk. Only time spent listening counts,
 * so a dropped call costs nobody a missed prompt.
 */
export class TrialRun {
  /** What to show. Replaced, never edited, when it changes. */
  view: TrialView;

  private readonly about: About;
  private readonly talkMs: number;
  private readonly recordedMs: Options["recordedMs"];
  private readonly prompts: TrialResult["prompts"] = [];
  private readonly moves: TrialResult["talk"]["moves"] = [];
  private readonly listeners = new Set<() => void>();
  private lastTickMs: number | null = null;
  private listening = false;
  /** Time spent listening so far. */
  private clockMs = 0;
  /** When this prompt, its outcome or the talk came up, on that clock. */
  private sinceMs = 0;
  /** The same moment in the recording. */
  private recordedFromMs: number | undefined;
  /** The last prompt, if nobody had said it when its time ran out. */
  private missed: { fromMs: number; untilMs: number } | null = null;

  constructor(
    about: About,
    talkSeconds: number,
    { withPrompts = true, recordedMs }: Options = {},
  ) {
    this.about = about;
    this.talkMs = talkSeconds * 1000;
    this.recordedMs = recordedMs;
    this.recordedFromMs = recordedMs?.();
    this.view = withPrompts
      ? { step: "say", index: 0, say: PROMPTS[0], last: null }
      : this.talkView();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Called about 4 times a second. */
  tick(nowMs: number, listening: boolean): void {
    const passedMs = nowMs - (this.lastTickMs ?? nowMs);
    this.lastTickMs = nowMs;
    this.listening = listening;
    if (!listening) return;
    this.clockMs += Math.min(passedMs, LONGEST_TICK_MS);

    const { view, elapsedMs } = this;
    if (view.step === "talk") this.showTalk();
    if (view.step !== "say") return;
    if (view.last) {
      if (elapsedMs >= SHOWN_MS) this.moveOn(view.index + 1);
    } else if (elapsedMs >= WAIT_MS) {
      this.missed = { fromMs: this.sinceMs, untilMs: this.clockMs };
      this.answer(view, null);
    }
  }

  heard(heard: TimedHeard, nowMs: number): void {
    if (!this.listening) return;
    const sinceTickMs = nowMs - (this.lastTickMs ?? nowMs);
    const beganMs =
      this.clockMs +
      Math.min(sinceTickMs, LONGEST_TICK_MS) -
      heard.delayMs -
      (heard.spokeUntilMs - heard.spokeFromMs);
    if (this.missed && beganMs < this.missed.untilMs) {
      // Begun in time, but the time ran out before the sentence did.
      if (beganMs >= this.missed.fromMs + READ_MS) this.answerLate(heard);
      return;
    }
    // After "Didn't catch that" people say it again, when the next prompt may be up.
    if (beganMs < this.sinceMs + READ_MS) return;

    if (this.view.step === "say" && !this.view.last) {
      if (isAnswer(this.view.say, heard.command)) this.answer(this.view, heard);
    } else if (this.view.step === "talk" && isMove(heard.command)) {
      this.moves.push({
        command: heard.command,
        confidence: heard.confidence,
        atSecond: Math.floor(this.elapsedMs / 1000),
      });
      this.showTalk();
    }
  }

  result(): TrialResult {
    const talkedMs = this.view.step === "say" ? 0 : this.elapsedMs;
    return {
      version: 1,
      ...this.about,
      prompts: this.prompts,
      talk: {
        seconds: Math.round(Math.min(talkedMs, this.talkMs) / 1000),
        ...(this.view.step !== "say" &&
          this.recordedFromMs !== undefined && {
            recordedFromMs: this.recordedFromMs,
          }),
        moves: this.moves,
      },
    };
  }

  private get elapsedMs(): number {
    return this.clockMs - this.sinceMs;
  }

  private answer(view: SayView, heard: TimedHeard | null): void {
    const fromMs = this.recordedFromMs;
    if (heard) this.missed = null;
    this.prompts.push({
      say: view.say,
      ...toAnswer(heard),
      ...(fromMs !== undefined && {
        recorded: { fromMs, toMs: this.recordedMs?.() ?? fromMs },
      }),
    });
    this.showOutcome(view);
  }

  private answerLate(heard: TimedHeard): void {
    const prompt = this.prompts[this.prompts.length - 1];
    if (!isAnswer(prompt.say, heard.command)) return;
    this.missed = null;
    Object.assign(prompt, toAnswer(heard));
    if (prompt.recorded && this.recordedMs) {
      prompt.recorded.toMs = this.recordedMs();
    }
    if (this.view.step === "say" && this.view.last) this.showOutcome(this.view);
  }

  private showOutcome(view: SayView): void {
    const prompt = this.prompts[this.prompts.length - 1];
    this.sinceMs = this.clockMs;
    this.show({
      ...view,
      last: {
        outcome: outcomeOf(prompt),
        heard: prompt.heard && commandLabel(prompt.heard),
      },
    });
  }

  private moveOn(index: number): void {
    this.sinceMs = this.clockMs;
    this.recordedFromMs = this.recordedMs?.();
    if (index < PROMPTS.length) {
      this.show({ step: "say", index, say: PROMPTS[index], last: null });
    } else {
      this.showTalk();
    }
  }

  private showTalk(): void {
    if (this.elapsedMs >= this.talkMs) {
      this.show({ step: "done" });
      return;
    }
    const next = this.talkView();
    const { view } = this;
    if (
      view.step === "talk" &&
      view.secondsLeft === next.secondsLeft &&
      view.topic === next.topic &&
      view.moves === next.moves
    ) {
      return;
    }
    this.show(next);
  }

  private talkView(): Extract<TrialView, { step: "talk" }> {
    const { elapsedMs, talkMs } = this;
    return {
      step: "talk",
      secondsLeft: Math.ceil((talkMs - elapsedMs) / 1000),
      topic: TOPICS[Math.floor((elapsedMs / talkMs) * TOPICS.length)],
      moves: this.moves.length,
    };
  }

  private show(view: TrialView): void {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }
}

function toAnswer(heard: TimedHeard | null) {
  return {
    heard: heard && heard.command,
    confidence: heard && heard.confidence,
    delayMs: heard && Math.round(heard.delayMs),
  };
}

/** A "no" to a friend does nothing in a game that hasn't asked anything. */
function isAnswer(say: string, heard: SpokenCommand): boolean {
  const asked = parseCommand(say.toLowerCase());
  return !asked || !isMove(asked) || isMove(heard);
}
