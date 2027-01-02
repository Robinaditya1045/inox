import { parseCommand } from "../../speech/commands";
import type { Utterance } from "../../speech/listenerCore";
import type { GameAction, GameState } from "../../types/game";
import { type HowSaid, myTurn, type VoiceStyle } from "./moves";
import type { PendingMove } from "./outbox";
import { Pause } from "./pause";
import {
  heardText,
  isUnfinishedCommand,
  type Meant,
  meaning,
  type Situation,
} from "./spoken";

/** Something said, and when its speaker began, as performance.now() has it. */
export type Said = Pick<
  Utterance,
  "text" | "words" | "confidence" | "tooLong"
> & { beganAt: number };

export interface VoiceSettings {
  /** I play by voice, and the listener is ready */
  isOn: boolean;
  /** Muted in the call. Only the talk key is heard then. */
  isMuted: boolean;
  isOnline: boolean;
  /** Listen only while the talk key is held */
  holdOnly: boolean;
  style: VoiceStyle;
  /** How sure the engine has to be of my words, 0 to 1 */
  sure: number;
}

export interface VoiceView {
  situation: Situation;
  isHeld: boolean;
  /** "Raise to how much?" is open */
  asksAmount: boolean;
  /** An answer, or why something I said wasn't done */
  note: string | null;
  /** I was missed twice in a row, so the buttons should stand out */
  isWeak: boolean;
  /** What it made of me then. "" if nothing. */
  heard: string;
  /** My cards are about to be turned up */
  isShowing: boolean;
  /** The hand after which I said that I keep my cards to myself */
  mucked: number | null;
}

/** Before anything was said. */
export const QUIET_VOICE: VoiceView = {
  situation: "talk",
  isHeld: false,
  asksAmount: false,
  note: null,
  isWeak: false,
  heard: "",
  isShowing: false,
  mucked: null,
};

/** Counted for each session, without the words. */
export type VoiceCount = "understood" | "cancelled" | "missed";

interface VoiceOptions {
  act: (action: GameAction, how: HowSaid) => void;
  confirm: () => void;
  cancel: () => void;
  hold: () => void;
  release: () => void;
  show: () => void;
  sitOut: (out: boolean) => void;
  /** The clock is about to run out while I am speaking */
  needTime: () => void;
  count: (what: VoiceCount) => void;
  /** Said aloud, for people who aren't looking */
  tell: (text: string) => void;
  /** Cut off what is being said: here begins something for the table */
  restart: () => void;
  /** And here it ends */
  finish: () => void;
  onView: (view: VoiceView) => void;
}

/**
 * What the dealer asks after "Raise". The screen has "Raise to how much?", which comes back
 * from loudspeakers as "raise", and "How much?" alone as "hundred".
 */
export const ASK_AMOUNT = "And how much?";

/** People answer as their turn begins, so words from just before it count. */
const HEAD_START_MS = 300;
/** People let go of a key while they finish their last word. */
const AFTER_KEY_MS = 300;
const SHOW_PAUSE_MS = 700;
const NOTE_MS = 6000;
/** More time is asked for with this much left, so that the request gets there. */
const SHORT_OF_TIME_MS = 1000;
const LAST_MOMENT_MS = 300;
const MISSES = 2;

/**
 * What the table does with my words. It knows whose turn it is, what is being asked and
 * whether the talk key is held, and from that, which words count right now. Moves go out
 * through the same outbox as those from buttons and keys.
 */
export class TableVoice {
  view = QUIET_VOICE;
  private readonly options: VoiceOptions;
  private settings: VoiceSettings = {
    isOn: false,
    isMuted: false,
    isOnline: false,
    holdOnly: false,
    style: "pause",
    sure: 1,
  };
  private state: GameState | null = null;
  private pending: PendingMove | null = null;

  /** Since when words can be about each of these */
  private since = { turn: 0, question: 0, after: 0 };
  private decision = "";
  private talkKey = { downAt: -Infinity, upAt: -Infinity };
  private isSpeaking = false;
  private partialText = "";
  private clockEndsAt = Infinity;
  private askedForTime = false;
  private misses = 0;
  /** The words behind a move, in case it is taken back */
  private readonly textOf = new WeakMap<GameAction, string>();
  private showText = "";

  private readonly showing = new Pause();
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private keyTimer: ReturnType<typeof setTimeout> | undefined;
  private clockTimers: ReturnType<typeof setTimeout>[] = [];

  constructor(options: VoiceOptions) {
    this.options = options;
  }

  set(settings: VoiceSettings): void {
    this.settings = settings;
    if (!settings.isOn) {
      this.misses = 0;
      this.showing.stop();
      this.change({ isHeld: false, asksAmount: false, note: null });
    }
    this.look();
  }

  /** The table as it is now, when that came, and my move on its way to it. */
  shown(state: GameState, at: number, pending: PendingMove | null): void {
    const before = { pending: this.pending, state: this.state };
    this.state = state;
    this.pending = pending;

    const turn = myTurn(state);
    const decision = turn ? `${turn.hand}.${turn.turn}` : "";
    if (decision !== this.decision) {
      this.decision = decision;
      this.since.turn = at;
      this.askedForTime = false;
      this.change({ asksAmount: false, ...(turn && { note: null }) });
    }
    if (pending) this.change({ asksAmount: false });
    if (pending?.mode === "ask" && pending !== before.pending) {
      this.since.question = performance.now();
    }
    if (state.me.can_show && !before.state?.me.can_show) this.since.after = at;
    if (!state.me.can_show) this.showing.stop();

    this.weighOutcome(before.pending, pending, decision);
    // I went on speaking, perhaps to say no, before the first part was understood.
    if (this.isSpeaking && pending !== before.pending) this.waitForMe();
    this.watchClock(at);
    this.look();
  }

  /** The raise panel was opened by hand, so an amount can be said now. */
  askAmount(): void {
    if (!this.settings.isOn) return;
    this.change({ asksAmount: true });
    this.look();
  }

  closeAmount(): void {
    this.change({ asksAmount: false });
    this.look();
  }

  /** The talk key goes down or up. */
  key(isDown: boolean): void {
    if (isDown === this.view.isHeld || !this.settings.isOn) return;
    clearTimeout(this.keyTimer);
    if (isDown) {
      this.talkKey.downAt = performance.now();
      this.options.restart();
    } else {
      this.talkKey.upAt = performance.now();
    }
    this.change({ isHeld: isDown });
    this.look();
    // On my turn the table listens on, and half a sentence could be a command.
    if (!isDown && this.view.situation === "talk") {
      this.keyTimer = setTimeout(() => this.options.finish(), AFTER_KEY_MS);
    }
  }

  speaking(isSpeaking: boolean): void {
    this.isSpeaking = isSpeaking;
    this.partialText = "";
    if (isSpeaking) this.waitForMe();
  }

  /** What the engine makes of it so far. */
  partial(text: string): void {
    this.partialText = text;
    this.askForTime();
  }

  /**
   * `situation` is what the engine that heard it was listening for. Returns whether it
   * meant something to the table.
   */
  said(said: Said, situation: Situation): boolean {
    const { state, settings } = this;
    if (!state || !settings.isOn || !settings.isOnline || state.frozen) {
      return false;
    }
    const isForKey = this.wasHeldFor(said);
    const now =
      situation === "amount" && !this.view.asksAmount ? "turn" : situation;
    const meant = meaning(said, {
      state,
      situation: now,
      sure: settings.sure,
      takesYes: this.pending?.isCheck === true,
    });
    if (said.beganAt < this.sinceWhen(meant, isForKey) - HEAD_START_MS) {
      this.goOn();
      return false;
    }
    switch (meant.do) {
      case "move":
        this.note(null);
        this.textOf.set(meant.action, said.text);
        this.options.act(meant.action, {
          style: settings.style,
          isUnclear: meant.unclear,
        });
        break;
      case "amount":
        this.note(null);
        this.askAmount();
        this.options.tell(ASK_AMOUNT);
        break;
      case "yes":
        if (this.pending?.mode === "ask") this.options.confirm();
        break;
      case "no":
        this.takeBack();
        break;
      case "show":
        this.showText = said.text;
        this.showing.start(SHOW_PAUSE_MS, () => {
          this.understood();
          this.options.show();
          this.look();
        });
        break;
      case "muck":
        this.understood();
        this.change({ mucked: state.hand?.number ?? null });
        break;
      case "sit":
        this.understood();
        this.options.sitOut(meant.out);
        this.answer(`OK, you’re dealt ${meant.out ? "out" : "in"}.`);
        break;
      case "tell":
        if (now === "key") this.understood();
        this.answer(meant.text, meant.aloud);
        break;
      case "nothing":
        if (isForKey) this.misunderstood(said);
    }
    this.goOn();
    this.look();
    return meant.do !== "nothing";
  }

  stop(): void {
    this.showing.stop();
    clearTimeout(this.noteTimer);
    clearTimeout(this.keyTimer);
    this.clockTimers.forEach(clearTimeout);
  }

  /** What to listen for. */
  private situation(): Situation {
    const { state, pending, settings, view } = this;
    if (!state || state.frozen || !settings.isOn || !settings.isOnline) {
      return "talk";
    }
    if (!view.isHeld && (settings.isMuted || settings.holdOnly)) return "talk";
    if (myTurn(state) && pending?.mode !== "sent") {
      if (pending?.mode === "ask") return "question";
      if (view.asksAmount) return "amount";
      return view.isHeld ? "key" : "turn";
    }
    if (view.isHeld) return "key";
    const hasMucked = view.mucked === state.hand?.number;
    return state.me.can_show && !hasMucked ? "after" : "talk";
  }

  /** Since when I can have meant this. Before that I was talking about something else. */
  private sinceWhen(meant: Meant, isForKey: boolean): number {
    const { turn, question, after } = this.since;
    switch (meant.do) {
      case "move":
      case "amount":
        return turn;
      case "yes":
        return Math.max(turn, question);
      case "tell":
        return isForKey ? -Infinity : turn;
      case "show":
      case "muck":
        return after;
      default:
        return -Infinity;
    }
  }

  private wasHeldFor({ beganAt }: Said): boolean {
    const { downAt, upAt } = this.talkKey;
    return (
      beganAt >= downAt - HEAD_START_MS && (this.view.isHeld || beganAt <= upAt)
    );
  }

  /** A "no": to a question, to a move or cards about to go, or to naming an amount. */
  private takeBack(): void {
    if (this.pending && this.pending.mode !== "sent") {
      this.options.cancel();
    } else if (this.showing.isRunning) {
      this.showing.stop();
      this.missed("cancelled", this.showText);
    } else {
      this.change({ asksAmount: false });
    }
  }

  /** I may be about to say "no". With nobody listening for that, it is only noise. */
  private waitForMe(): void {
    if (this.situation() === "talk") return;
    if (isGoing(this.pending)) this.options.hold();
    this.showing.hold();
  }

  /** What I said last is dealt with, so whatever waited for it goes on. */
  private goOn(): void {
    if (this.isSpeaking) return;
    this.options.release();
    this.showing.release();
  }

  /** Counts what became of a move I spoke. */
  private weighOutcome(
    before: PendingMove | null,
    now: PendingMove | null,
    decision: string,
  ): void {
    if (before === now) return;
    const isGone = now?.mode === "sent";
    if (isGone && before?.mode !== "sent") {
      // A press of a button ends a row of misses as well.
      this.misses = 0;
      if (now.source === "voice") this.options.count("understood");
    }
    const wasSpoken = before?.source === "voice" && before.mode !== "sent";
    const isSameTurn = `${before?.hand}.${before?.turn}` === decision;
    if (wasSpoken && isSameTurn && now?.action !== before.action) {
      this.missed("cancelled", this.textOf.get(before.action) ?? "");
    }
  }

  private understood(): void {
    this.misses = 0;
    this.options.count("understood");
  }

  private misunderstood({ text, confidence }: Said): void {
    const heard = heardText(text);
    const isUnclear = confidence < this.settings.sure && parseCommand(text);
    this.missed("missed", text);
    this.note(
      !heard
        ? "I didn’t catch that."
        : isUnclear
          ? `I’m not sure you said “${heard}”. Say it once more.`
          : `Heard “${heard}”. That isn’t a command.`,
    );
  }

  private missed(how: "cancelled" | "missed", text: string): void {
    this.misses += 1;
    this.options.count(how);
    this.change({ heard: heardText(text) });
  }

  private answer(text: string, aloud = text): void {
    this.note(text);
    this.options.tell(aloud);
  }

  private note(note: string | null): void {
    clearTimeout(this.noteTimer);
    this.change({ note });
    if (note) {
      this.noteTimer = setTimeout(() => this.change({ note: null }), NOTE_MS);
    }
  }

  /** Sets a timer for what has to happen just before my clock runs out. */
  private watchClock(at: number): void {
    this.clockTimers.forEach(clearTimeout);
    this.clockTimers = [];
    const clock = this.state?.clock;
    this.clockEndsAt =
      clock && this.decision
        ? at + clock.left_ms + clock.bank_ms
        : Number.POSITIVE_INFINITY;
    if (this.clockEndsAt === Number.POSITIVE_INFINITY) return;
    const left = this.clockEndsAt - performance.now();
    this.clockTimers = [
      setTimeout(() => this.askForTime(), left - SHORT_OF_TIME_MS),
      setTimeout(() => {
        const { pending } = this;
        if (pending?.source === "voice" && isGoing(pending)) {
          this.options.confirm();
        }
      }, left - LAST_MOMENT_MS),
    ];
    this.askForTime();
  }

  private askForTime(): void {
    const left = this.clockEndsAt - performance.now();
    if (left > SHORT_OF_TIME_MS || this.askedForTime || !this.isSpeaking) {
      return;
    }
    if (this.pending || this.situation() === "talk") return;
    if (!isUnfinishedCommand(this.partialText)) return;
    this.askedForTime = true;
    this.options.needTime();
  }

  /** Works out what to show and listen for again. */
  private look(): void {
    this.change({
      situation: this.situation(),
      isWeak: this.misses >= MISSES,
      isShowing: this.showing.isRunning,
    });
  }

  private change(parts: Partial<VoiceView>): void {
    const view = { ...this.view, ...parts };
    const keys = Object.keys(view) as (keyof VoiceView)[];
    if (keys.every((key) => view[key] === this.view[key])) return;
    this.view = view;
    this.options.onView(view);
  }
}

/** About to go by itself, because I said so. A move from the keys doesn't wait for talk. */
const isGoing = (pending: PendingMove | null): boolean =>
  pending?.mode === "pause" && pending.source === "voice";
