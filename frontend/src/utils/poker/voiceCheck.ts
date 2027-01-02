import {
  isMove,
  parseCommand,
  sameCommand,
  type SpokenCommand,
} from "../../speech/commands";
import type { Utterance } from "../../speech/listenerCore";
import { heardText } from "./spoken";

interface Phrase {
  phrase: string;
  is: SpokenCommand;
  /** What to try if it isn't understood */
  advice: string;
}

const PHRASES: Phrase[] = [
  {
    phrase: "Call",
    is: { kind: "call" },
    advice: "For “call”, try “call it” or “I call”.",
  },
  {
    phrase: "Fold",
    is: { kind: "fold" },
    advice: "For “fold”, try “I’m out”.",
  },
  {
    phrase: "Raise to two hundred",
    is: { kind: "raise-to", amount: 200 },
    advice: "For a raise, try the amount without “to”: “raise two hundred”.",
  },
  {
    phrase: "All in",
    is: { kind: "all-in" },
    advice: "For “all in”, try “I’m all in”.",
  },
];
export const CHECK_STEPS = PHRASES.length;

const ANSWER_MS = 8000;
const TRIES = 2;
/** Silences in a row, with nothing heard before, after which there is no point in going on */
const DEAF_AFTER = 3;
/** What the listener asks for without a check, and never more */
export const MOST_SURE = 0.95;
/** Below this, words from a conversation get through. */
const LEAST_SURE = 0.8;

const NO_SOUND =
  "No sound of you got through. Check which microphone your browser uses, and that it isn’t switched off.";

const ASKS =
  "I’ll ask before each of your moves. You can change that in the voice settings.";

export interface CheckResult {
  /** Phrases understood */
  right: number;
  /** How sure the listener has to be with this voice, 0 to 1 */
  sure: number;
  /** A move said with this voice may be taken for another, so each needs a yes */
  isUnsafe: boolean;
  advice: string[];
}

export interface CheckView {
  /** From 1 */
  step: number;
  phrase: string;
  /** Why it asks again */
  hint: string | null;
  /** Once it is over */
  result: CheckResult | null;
}

/** Has somebody say four phrases, to find a bad microphone before chips depend on it. */
export class VoiceCheck {
  view: CheckView = {
    step: 1,
    phrase: PHRASES[0].phrase,
    hint: null,
    result: null,
  };
  private readonly onView: (view: CheckView) => void;
  private isRunning = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  private silences = 0;
  private hasHeard = false;
  private isMixedUp = false;
  private sures: number[] = [];
  private advice: string[] = [];

  constructor(onView: (view: CheckView) => void) {
    this.onView = onView;
  }

  /** Begins, or goes on after my turn. */
  resume(): void {
    this.isRunning = true;
    this.wait();
  }

  pause(): void {
    this.isRunning = false;
    clearTimeout(this.timer);
  }

  speaking(isSpeaking: boolean): void {
    if (isSpeaking) clearTimeout(this.timer);
    else this.wait();
  }

  said(
    said: Pick<Utterance, "text" | "words" | "confidence" | "tooLong">,
  ): void {
    const text = heardText(said.text);
    if (!this.isRunning || this.view.result || !text) return;
    this.hasHeard = true;
    const command = said.tooLong ? null : parseCommand(said.text);
    if (command && sameCommand(command, PHRASES[this.view.step - 1].is)) {
      this.sures.push(said.confidence);
      this.next();
      return;
    }
    // Below that it would have asked.
    if (command && isMove(command) && said.confidence >= LEAST_SURE) {
      this.isMixedUp = true;
    }
    this.missed(
      text === "…"
        ? "That wasn’t clear. Once more."
        : `Heard “${text}”. Once more.`,
    );
  }

  private wait(): void {
    clearTimeout(this.timer);
    if (!this.isRunning || this.view.result) return;
    this.timer = setTimeout(() => {
      this.silences += 1;
      if (!this.hasHeard && this.silences === DEAF_AFTER) {
        this.advice = [NO_SOUND];
        this.finish();
        return;
      }
      this.missed("I didn’t hear you. Once more.");
    }, ANSWER_MS);
  }

  private missed(hint: string): void {
    this.tries += 1;
    if (this.tries < TRIES) {
      this.show({ ...this.view, hint });
      return;
    }
    this.advice.push(PHRASES[this.view.step - 1].advice);
    this.next();
  }

  private next(): void {
    this.tries = 0;
    const { step } = this.view;
    if (step === CHECK_STEPS) {
      this.finish();
      return;
    }
    this.show({
      step: step + 1,
      phrase: PHRASES[step].phrase,
      hint: null,
      result: null,
    });
  }

  private finish(): void {
    const lowest = Math.min(MOST_SURE, ...this.sures);
    const isUnsafe =
      this.isMixedUp || (this.hasHeard && this.sures.length < CHECK_STEPS);
    this.show({
      ...this.view,
      hint: null,
      result: {
        right: this.sures.length,
        sure: Math.max(lowest, LEAST_SURE),
        isUnsafe,
        advice: isUnsafe ? [ASKS, ...this.advice] : this.advice,
      },
    });
  }

  private show(view: CheckView): void {
    this.view = view;
    this.onView(view);
    this.wait();
  }
}
