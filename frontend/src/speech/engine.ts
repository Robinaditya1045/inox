export interface SpokenWord {
  word: string;
  /** 0 to 1 */
  confidence: number;
  /** How long it took to say */
  seconds: number;
}

/** What the engine made of some speech. Words it doesn't know are "[unk]". */
export interface EngineText {
  text: string;
  /** The least sure word, 0 to 1. 1 when there are no words. */
  confidence: number;
  /** One by one, from an engine that can tell. */
  words?: SpokenWord[];
}

/**
 * Turns speech into text. Everything else in this folder works with any engine
 * that fits this, so the engine can be swapped.
 */
export interface SpeechEngine {
  /** The engine ended a piece by itself, mid-speech. */
  onPiece: (piece: EngineText) => void;
  /** What it makes of the current piece so far. */
  onPartial: (text: string) => void;
  /** 16 kHz mono. */
  feed(samples: Float32Array): void;
  /** Ends the utterance and returns what was left of it. */
  finish(): Promise<EngineText>;
  dispose(): void;
}

/** Loaded once, and then told what to expect as often as needed. That takes no time. */
export interface SpeechModel {
  listenFor(phrases: string[]): SpeechEngine;
  /** Ends its engines too. */
  dispose(): void;
}
