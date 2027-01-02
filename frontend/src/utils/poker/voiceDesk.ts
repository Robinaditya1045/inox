import type { DealerVoice } from "../../speech/dealerVoice";
import type { SpeechEngine } from "../../speech/engine";
import type {
  MoveListener,
  MoveListenerOptions,
} from "../../speech/moveListener";
import type { GameAction, GameState } from "../../types/game";
import { dealerSays } from "./dealer";
import {
  type HowSaid,
  type MoveSource,
  myTurn,
  type VoiceStyle,
} from "./moves";
import type { PendingMove } from "./outbox";
import type { Situation } from "./spoken";
import {
  QUIET_VOICE,
  TableVoice,
  type VoiceCount,
  type VoiceSettings,
  type VoiceView,
} from "./tableVoice";
import { type CheckResult, type CheckView, VoiceCheck } from "./voiceCheck";

/**
 * One for each list of words, all on one model. The voice check has its own, so that what
 * is said for it can never be a move.
 */
export type Engines = Record<
  Exclude<Situation, "talk"> | "check",
  SpeechEngine
>;

export interface DeskSettings extends VoiceSettings {
  hasDealer: boolean;
}

export interface DeskView {
  voice: VoiceView;
  /** The voice check while it is open, with its result at the end */
  check: CheckView | null;
  /** It waits, because it is my turn */
  isCheckPaused: boolean;
  isSpeaking: boolean;
  /** False when nothing comes from the microphone any more */
  hasSound: boolean;
}

export const QUIET_DESK: DeskView = {
  voice: QUIET_VOICE,
  check: null,
  isCheckPaused: false,
  isSpeaking: false,
  hasSound: true,
};

type Dealer = Pick<
  DealerVoice,
  "say" | "hush" | "speaking" | "understood" | "hearsItself"
>;

interface DeskGame {
  act: (action: GameAction, source: MoveSource, how?: HowSaid) => void;
  confirm: () => void;
  cancel: () => void;
  hold: () => void;
  release: () => void;
  show: () => void;
  sitOut: (out: boolean, post: boolean) => void;
  speaking: () => void;
  countVoice: (what: VoiceCount) => void;
}

interface DeskOptions {
  /** The game as it is now: what it is given changes with the table. */
  game: () => DeskGame;
  dealer: (onDone: () => void) => Dealer;
  startListener: (options: MoveListenerOptions) => MoveListener;
  /** From the voice check: how sure the listener has to be, and how moves go now */
  onChecked: (sure: number, style: VoiceStyle) => void;
  onView: (view: DeskView) => void;
}

/** Sound comes 50 times a second. This long without any, and nobody is heard. */
const SILENT_AFTER_MS = 1500;
const LOOK_MS = 500;

/**
 * Where the microphone, the table's ear, the dealer's voice and the voice check meet. It
 * gives the microphone the words that count at the moment, and passes on what is said.
 */
export class VoiceDesk {
  view = QUIET_DESK;
  private readonly options: DeskOptions;
  private readonly voice: TableVoice;
  private readonly dealer: Dealer;
  private check: VoiceCheck | null = null;
  private hasDealer = false;
  private style: VoiceStyle = "pause";
  /** How I liked it before a check went badly */
  private styleBefore: VoiceStyle | null = null;
  private state: GameState | null = null;
  private pending: PendingMove | null = null;

  private stream: MediaStream | null = null;
  private engines: Engines | null = null;
  private listener: MoveListener | null = null;
  private lastSoundMs = 0;
  private soundTimer: ReturnType<typeof setInterval> | undefined;

  constructor(options: DeskOptions) {
    this.options = options;
    const { game } = options;
    this.voice = new TableVoice({
      act: (action, how) => game().act(action, "voice", how),
      confirm: () => game().confirm(),
      cancel: () => game().cancel(),
      hold: () => game().hold(),
      release: () => game().release(),
      show: () => game().show(),
      // Nobody is made to pay a blind early by a word.
      sitOut: (out) => game().sitOut(out, false),
      needTime: () => game().speaking(),
      count: (what) => game().countVoice(what),
      tell: (text) => this.speak(text),
      restart: () => this.listener?.restart(),
      finish: () => this.listener?.finish(),
      onView: (voice) => {
        this.change({ voice });
        this.look();
      },
    });
    this.dealer = options.dealer(() => this.dealerDone());
  }

  set({ hasDealer, ...settings }: DeskSettings): void {
    if (this.hasDealer && !hasDealer) this.dealer.hush();
    this.hasDealer = hasDealer;
    this.style = settings.style;
    this.voice.set(settings);
    if (!settings.isOn) this.closeCheck();
    this.look();
  }

  /** As TableVoice has it. */
  shown(state: GameState, at: number, pending: PendingMove | null): void {
    const before = { state: this.state, pending: this.pending };
    this.state = state;
    this.pending = pending;

    const news = dealerSays(before.state, state);
    if (news) this.speak(news);
    else if (news === "") this.dealer.hush();
    const isAsked =
      pending?.mode === "ask" &&
      pending.source === "voice" &&
      pending !== before.pending;
    if (isAsked) this.speak(pending.aloud ?? pending.question ?? "");

    this.voice.shown(state, at, pending);
    this.look();
  }

  /** Listens to this microphone, or to none. */
  hear(stream: MediaStream | null, engines: Engines | null): void {
    if (stream === this.stream && engines === this.engines) return;
    this.stream = stream;
    this.engines = engines;
    this.stopListening();
    if (!stream || !engines) return;

    this.lastSoundMs = performance.now();
    this.soundTimer = setInterval(() => {
      const quietMs = performance.now() - this.lastSoundMs;
      this.change({ hasSound: quietMs < SILENT_AFTER_MS });
    }, LOOK_MS);
    this.listener = this.options.startListener({
      stream,
      engine: this.engine(),
      onFrame: () => (this.lastSoundMs = performance.now()),
      onSpeaking: (isSpeaking) => this.speaking(isSpeaking),
      onPartial: (text) => this.voice.partial(text),
      onUtterance: (said, by) => {
        if (by === engines.check) {
          this.check?.said(said);
          return;
        }
        const names = Object.keys(engines) as Exclude<Situation, "talk">[];
        const situation = names.find((name) => engines[name] === by) ?? "talk";
        if (this.voice.said(said, situation)) this.dealer.understood();
      },
    });
  }

  key(isDown: boolean): void {
    if (isDown) this.dealer.hush();
    this.voice.key(isDown);
  }

  askAmount(): void {
    this.voice.askAmount();
  }

  closeAmount(): void {
    this.voice.closeAmount();
  }

  startCheck(): void {
    this.check?.pause();
    this.check = new VoiceCheck((check) => {
      this.change({ check });
      if (check.result) this.checked(check.result);
      this.look();
    });
    this.change({ check: this.check.view, isCheckPaused: true });
    this.look();
  }

  closeCheck(): void {
    this.check?.pause();
    this.check = null;
    this.change({ check: null, isCheckPaused: false });
    this.look();
  }

  /** Call it from a click: browsers start sound only once the page has been touched. */
  wake(): void {
    this.listener?.wake();
  }

  stop(): void {
    this.check?.pause();
    this.voice.stop();
    this.dealer.hush();
    this.hasDealer = false;
    this.stopListening();
  }

  private stopListening(): void {
    clearInterval(this.soundTimer);
    this.listener?.stop();
    this.listener = null;
    if (this.view.isSpeaking) this.speaking(false);
    this.change({ hasSound: true });
  }

  private speaking(isSpeaking: boolean): void {
    this.change({ isSpeaking });
    this.dealer.speaking(isSpeaking);
    this.voice.speaking(isSpeaking);
    this.check?.speaking(isSpeaking);
  }

  private speak(text: string): void {
    if (this.hasDealer) this.dealer.say(text);
  }

  /** With loudspeakers, what the dealer said is in front of my answer. */
  private dealerDone(): void {
    if (this.dealer.hearsItself && this.view.isSpeaking) {
      this.listener?.drop("sentence");
    }
  }

  private checked({ sure, isUnsafe }: CheckResult): void {
    if (isUnsafe) this.styleBefore ??= this.style;
    const style = isUnsafe ? "ask" : (this.styleBefore ?? this.style);
    if (!isUnsafe) this.styleBefore = null;
    this.options.onChecked(sure, style);
  }

  private isChecking(): boolean {
    return this.check !== null && !this.check.view.result;
  }

  /** What the microphone should be listened to for, or null. */
  private engine(): SpeechEngine | null {
    const { engines } = this;
    if (!engines) return null;
    if (this.isChecking() && !this.view.isCheckPaused) return engines.check;
    const { situation } = this.voice.view;
    return situation === "talk" ? null : engines[situation];
  }

  /** Works out again who listens. */
  private look(): void {
    const isMyTurn = this.state !== null && myTurn(this.state) !== null;
    if (this.isChecking() && isMyTurn !== this.view.isCheckPaused) {
      this.change({ isCheckPaused: isMyTurn });
      if (isMyTurn) this.check?.pause();
      else this.check?.resume();
    }
    this.listener?.use(this.engine());
  }

  private change(parts: Partial<DeskView>): void {
    const view = { ...this.view, ...parts };
    const keys = Object.keys(view) as (keyof DeskView)[];
    if (keys.every((key) => view[key] === this.view[key])) return;
    this.view = view;
    this.options.onView(view);
  }
}
