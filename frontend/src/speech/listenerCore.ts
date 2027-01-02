import { mayContinue, parseCommand } from "./commands";
import type { EngineText, SpeechEngine, SpokenWord } from "./engine";
import { VoiceActivity } from "./voiceActivity";

/** A command is acted on without asking only when its least sure word is this sure. */
export const SURE = 0.95;

/** Silence that ends a command nothing can be added to, such as "call". */
const WAIT_COMPLETE_MS = 250;
/** Silence that ends anything else: "raise to two hundred" may go on with "and fifty". */
const WAIT_MORE_MS = 500;
/**
 * Sound from just before speech was noticed, so its first consonant isn't cut off. Also how
 * far into a word an engine may still be given it: people answer as their turn begins.
 */
export const LOOKBACK_MS = 300;
/** People are quiet for less than this between the words of a sentence. */
const BETWEEN_WORDS_MS = 150;
/** Speech that goes on for longer than this is talk, whatever it contains. */
const LONGEST_COMMAND_MS = 6000;

/** 20 ms of sound. */
export interface Frame {
  /** 16 kHz mono. */
  samples: Float32Array;
  rms: number;
  /** When it ended, on the audio clock. */
  atMs: number;
}

/** One uninterrupted stretch of speech, whatever was in it. */
export interface Utterance {
  /** "" if the engine made nothing of it */
  text: string;
  words: SpokenWord[];
  /** The least sure word, 0 to 1. */
  confidence: number;
  /** When the speaker's first and last sounds were, on the audio clock. */
  spokeFromMs: number;
  spokeUntilMs: number;
  /** It went on for so long that it can only have been talk. */
  tooLong: boolean;
}

export interface Hearing {
  /** `engine` is the one that put it into words. */
  onUtterance: (said: Utterance, engine: SpeechEngine) => void;
  /** Somebody starts or stops speaking, whether an engine listens or not. */
  onSpeaking?: (isSpeaking: boolean) => void;
  /** What the engine makes of it so far. */
  onPartial?: (text: string) => void;
}

interface Stretch {
  /** Null if nobody wanted to know what was said when it began. */
  engine: SpeechEngine | null;
  /** Pieces the engine already ended. It does that by itself, even mid-sentence. */
  pieces: EngineText[];
  partial: string;
  tooLong: boolean;
  dropped: boolean;
}

/**
 * Cuts sound into stretches of speech and has each put into words. It waits for people to
 * really stop, so that a command can be told from a sentence with that word in it.
 */
export class ListenerCore {
  private engine: SpeechEngine | null = null;
  private readonly hearing: Hearing;
  private readonly voice = new VoiceActivity();
  /** The newest frames no engine has been given. */
  private recent: Frame[] = [];
  private open: Stretch | null = null;
  /** Ended stretches whose last words their engine still owes, oldest first. */
  private closing: Stretch[] = [];
  private nowMs = 0;
  /** Since when it waits for a pause in a sentence that was dropped */
  private skippingSinceMs: number | null = null;

  constructor(engine: SpeechEngine | null, hearing: Hearing) {
    this.hearing = hearing;
    this.use(engine);
  }

  /**
   * Who puts the next stretch into words, or null to only notice speech. One that is going
   * on stays with the engine it has. If it has none and has only just begun, it is given to
   * this one from its start.
   */
  use(engine: SpeechEngine | null): void {
    this.engine = engine;
    if (!engine) return;
    engine.onPiece = (piece) => {
      const stretch = this.answering(engine);
      if (!stretch) return;
      stretch.pieces.push(piece);
      stretch.partial = "";
    };
    engine.onPartial = (text) => {
      const stretch = this.answering(engine);
      if (!stretch) return;
      stretch.partial = text;
      if (stretch === this.open) {
        this.hearing.onPartial?.(textOf([...stretch.pieces, { text }]));
      }
    };
    const isNew = this.nowMs - this.voice.startedAtMs <= LOOKBACK_MS;
    if (this.open && !this.open.engine && isNew) {
      this.open.engine = engine;
      this.catchUp(engine);
    }
  }

  /**
   * Forgets what is being said. What comes next counts as a new sentence, or with
   * "sentence", only what comes after a pause.
   */
  drop(what: "so far" | "sentence" = "so far"): void {
    if (what === "sentence") this.skippingSinceMs = this.nowMs;
    this.recent = [];
    if (!this.open) return;
    this.open.dropped = true;
    this.end(this.open);
  }

  /** Here begins something for the listener. What has only just begun is part of it. */
  restart(): void {
    this.skippingSinceMs = null;
    if (this.nowMs - this.voice.startedAtMs > LOOKBACK_MS) this.drop();
  }

  /** And here it ends, without waiting for silence. */
  finish(): void {
    if (this.open) this.end(this.open);
  }

  push(frame: Frame): void {
    this.nowMs = frame.atMs;
    this.voice.push(frame.rms, frame.atMs);
    if (this.isSkipping()) return;
    if (!this.voice.speaking) {
      this.remember(frame);
      return;
    }

    const { engine } = this;
    if (!this.open) {
      this.open = {
        engine,
        pieces: [],
        partial: "",
        tooLong: false,
        dropped: false,
      };
      if (engine) this.catchUp(engine);
      this.hearing.onSpeaking?.(true);
    }
    const stretch = this.open;
    if (frame.atMs - this.voice.startedAtMs >= LONGEST_COMMAND_MS) {
      stretch.tooLong = true;
    } else if (stretch.engine) {
      stretch.engine.feed(frame.samples);
    } else {
      this.remember(frame);
    }

    const quietMs = frame.atMs - this.voice.lastLoudAtMs;
    if (quietMs >= patience(stretch)) this.end(stretch);
  }

  private isSkipping(): boolean {
    if (this.skippingSinceMs === null) return false;
    const quietSince = this.voice.speaking
      ? this.voice.lastLoudAtMs
      : this.skippingSinceMs;
    if (this.nowMs - quietSince < BETWEEN_WORDS_MS) return true;
    this.voice.close();
    this.skippingSinceMs = null;
    return false;
  }

  /**
   * The stretch this engine's next words belong to. It answers in order, so that is
   * the oldest one still waiting, even if someone is already speaking again.
   */
  private answering(engine: SpeechEngine): Stretch | null {
    const oldest = this.closing.find((stretch) => stretch.engine === engine);
    return oldest ?? (this.open?.engine === engine ? this.open : null);
  }

  private remember(frame: Frame): void {
    // Speech is noticed a few frames late, so keep a little more than we look back.
    const from = frame.atMs - 2 * LOOKBACK_MS - 100;
    this.recent = this.recent.filter((earlier) => earlier.atMs > from);
    this.recent.push(frame);
  }

  /** Gives an engine the open stretch from just before its first sound. */
  private catchUp(engine: SpeechEngine): void {
    const from = this.voice.startedAtMs - LOOKBACK_MS;
    for (const earlier of this.recent) {
      if (earlier.atMs >= from) engine.feed(earlier.samples);
    }
    this.recent = [];
  }

  private end(stretch: Stretch): void {
    const spokeFromMs = this.voice.startedAtMs;
    const spokeUntilMs = this.voice.lastLoudAtMs;
    this.voice.close();
    this.open = null;
    this.hearing.onSpeaking?.(false);
    const { engine } = stretch;
    if (!engine) return;
    this.closing.push(stretch);

    void engine.finish().then((last) => {
      this.closing.splice(this.closing.indexOf(stretch), 1);
      if (stretch.dropped) return;
      const said = [...stretch.pieces, last].filter((piece) => piece.text);
      const utterance = {
        text: textOf(said),
        words: said.flatMap((piece) => piece.words ?? []),
        confidence: Math.min(1, ...said.map((piece) => piece.confidence)),
        spokeFromMs,
        spokeUntilMs,
        tooLong: stretch.tooLong,
      };
      this.hearing.onUtterance(utterance, engine);
    });
  }
}

function textOf(pieces: { text: string }[]): string {
  return pieces.map((piece) => piece.text).join(" ");
}

/** How much silence ends a stretch, going by what has been heard of it. */
function patience(stretch: Stretch): number {
  const soFar = [...stretch.pieces, { text: stretch.partial }];
  const command = parseCommand(textOf(soFar));
  return command && !mayContinue(command) ? WAIT_COMPLETE_MS : WAIT_MORE_MS;
}
