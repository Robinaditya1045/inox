import {
  isAmbiguous,
  mayContinue,
  parseCommand,
  type SpokenCommand,
} from "./commands";
import type { EngineText, SpeechEngine } from "./engine";
import { VoiceActivity } from "./voiceActivity";

/** A command is acted on without asking only when its least sure word is this sure. */
export const SURE = 0.95;
/** At most this sure of what has two meanings, so that it is asked about. */
const ASK = 0.5;

/** Silence that ends a command nothing can be added to, such as "call". */
const WAIT_COMPLETE_MS = 250;
/** Silence that ends anything else: "raise to two hundred" may go on with "and fifty". */
const WAIT_MORE_MS = 500;
/** Sound from just before speech was noticed, so its first consonant isn't cut off. */
const LOOKBACK_MS = 300;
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

export interface Heard {
  command: SpokenCommand;
  /** The least sure word, 0 to 1. */
  confidence: number;
  /** When the speaker's first and last sounds were, on the audio clock. */
  spokeFromMs: number;
  spokeUntilMs: number;
}

/** One uninterrupted stretch of speech. */
interface Stretch {
  /** Pieces the engine already ended. It does that by itself, even mid-sentence. */
  pieces: EngineText[];
  partial: string;
  tooLong: boolean;
}

/**
 * Decides what a player said. It waits for them to really stop, and takes the
 * whole stretch of speech or nothing, so "I think he's going to fold" is not a fold.
 */
export class ListenerCore {
  private readonly engine: SpeechEngine;
  private readonly onHeard: (heard: Heard) => void;
  private readonly voice = new VoiceActivity();
  /** Recent frames from before anyone spoke. */
  private recent: Frame[] = [];
  private open: Stretch | null = null;
  /** Ended stretches whose last words the engine still owes, oldest first. */
  private closing: Stretch[] = [];

  constructor(engine: SpeechEngine, onHeard: (heard: Heard) => void) {
    this.engine = engine;
    this.onHeard = onHeard;
    engine.onPiece = (piece) => {
      const stretch = this.answering();
      if (!stretch) return;
      stretch.pieces.push(piece);
      stretch.partial = "";
    };
    engine.onPartial = (text) => {
      const stretch = this.answering();
      if (stretch) stretch.partial = text;
    };
  }

  push(frame: Frame): void {
    this.voice.push(frame.rms, frame.atMs);
    if (!this.voice.speaking) {
      this.remember(frame);
      return;
    }

    if (!this.open) {
      this.open = { pieces: [], partial: "", tooLong: false };
      const from = this.voice.startedAtMs - LOOKBACK_MS;
      for (const earlier of this.recent) {
        if (earlier.atMs >= from) this.engine.feed(earlier.samples);
      }
      this.recent = [];
    }
    if (frame.atMs - this.voice.startedAtMs < LONGEST_COMMAND_MS) {
      this.engine.feed(frame.samples);
    } else {
      this.open.tooLong = true;
    }

    const quietMs = frame.atMs - this.voice.lastLoudAtMs;
    if (quietMs >= patience(this.open)) this.end(this.open);
  }

  /**
   * The stretch the engine's next words belong to. It answers in order, so that is
   * the oldest one still waiting, even if someone is already speaking again.
   */
  private answering(): Stretch | null {
    return this.closing[0] ?? this.open;
  }

  private remember(frame: Frame): void {
    // Speech is noticed a few frames late, so keep a little more than we look back.
    const from = frame.atMs - LOOKBACK_MS - 100;
    this.recent = this.recent.filter((earlier) => earlier.atMs > from);
    this.recent.push(frame);
  }

  private end(stretch: Stretch): void {
    const spokeFromMs = this.voice.startedAtMs;
    const spokeUntilMs = this.voice.lastLoudAtMs;
    this.voice.close();
    this.open = null;
    this.closing.push(stretch);

    void this.engine.finish().then((last) => {
      this.closing.shift();
      if (stretch.tooLong) return;
      const said = [...stretch.pieces, last].filter((piece) => piece.text);
      const command = parseCommand(textOf(said));
      if (!command) return;
      const confidence = Math.min(
        ...said.map((piece) => piece.confidence),
        isAmbiguous(textOf(said)) ? ASK : 1,
      );
      this.onHeard({ command, confidence, spokeFromMs, spokeUntilMs });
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
