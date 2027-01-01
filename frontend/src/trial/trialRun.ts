import { commandLabel, isMove } from "../speech/commands";
import type { TimedHeard } from "../speech/moveListener";
import { outcomeOf, type Outcome, type TrialResult } from "./score";
import { PROMPTS, TOPICS } from "./script";

/** How long what it heard stays on screen before the next prompt. */
const SHOWN_MS = 1200;
/** How long a prompt waits to be said. */
const WAIT_MS = 8000;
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

/**
 * One person's trial: 30 prompts, then a talk. Only time spent listening counts,
 * so a dropped call costs nobody a missed prompt.
 */
export class TrialRun {
  /** What to show. Replaced, never edited, when it changes. */
  view: TrialView = { step: "say", index: 0, say: PROMPTS[0], last: null };

  private readonly about: About;
  private readonly talkMs: number;
  private readonly prompts: TrialResult["prompts"] = [];
  private readonly moves: TrialResult["talk"]["moves"] = [];
  private readonly listeners = new Set<() => void>();
  private lastTickMs: number | null = null;
  private listening = false;
  /** Time spent listening since this prompt, its outcome or the talk came up. */
  private elapsedMs = 0;

  constructor(about: About, talkSeconds: number) {
    this.about = about;
    this.talkMs = talkSeconds * 1000;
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
    this.elapsedMs += Math.min(passedMs, LONGEST_TICK_MS);

    const { view } = this;
    if (view.step === "talk") this.showTalk();
    if (view.step !== "say") return;
    if (view.last) {
      if (this.elapsedMs >= SHOWN_MS) this.moveOn(view.index + 1);
    } else if (this.elapsedMs >= WAIT_MS) {
      this.answer(view, null);
    }
  }

  heard(heard: TimedHeard): void {
    if (!this.listening) return;
    if (this.view.step === "say" && !this.view.last) {
      this.answer(this.view, heard);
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
        moves: this.moves,
      },
    };
  }

  private answer(view: SayView, heard: TimedHeard | null): void {
    const prompt = {
      say: view.say,
      heard: heard && heard.command,
      confidence: heard && heard.confidence,
      delayMs: heard && Math.round(heard.delayMs),
    };
    this.prompts.push(prompt);
    this.elapsedMs = 0;
    this.show({
      ...view,
      last: {
        outcome: outcomeOf(prompt),
        heard: heard && commandLabel(heard.command),
      },
    });
  }

  private moveOn(index: number): void {
    this.elapsedMs = 0;
    if (index < PROMPTS.length) {
      this.show({ step: "say", index, say: PROMPTS[index], last: null });
    } else {
      this.showTalk();
    }
  }

  private showTalk(): void {
    const leftMs = this.talkMs - this.elapsedMs;
    if (leftMs <= 0) {
      this.show({ step: "done" });
      return;
    }
    const topic =
      TOPICS[Math.floor((this.elapsedMs / this.talkMs) * TOPICS.length)];
    const secondsLeft = Math.ceil(leftMs / 1000);
    const { view } = this;
    if (
      view.step === "talk" &&
      view.secondsLeft === secondsLeft &&
      view.topic === topic &&
      view.moves === this.moves.length
    ) {
      return;
    }
    this.show({ step: "talk", secondsLeft, topic, moves: this.moves.length });
  }

  private show(view: TrialView): void {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }
}
