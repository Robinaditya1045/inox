/** Below this nothing counts as speech, however quiet the room. */
const QUIETEST_SPEECH = 0.01;
/** How far above the room's own noise speech has to be. */
const ABOVE_NOISE = 3;
/** The noise level is the quietest frame of the last 3 seconds. */
const NOISE_WINDOW_FRAMES = 150;
/** How long a stretch may keep the noise level it started with. */
const HOLD_NOISE_MS = 6000;
/** Speech opens on 3 loud frames out of 5, so a click or a cough doesn't. */
const FRAMES_TO_OPEN = 3;
const OPENING_WINDOW_MS = 100;

/** Tells speech from quiet, one 20 ms frame at a time. */
export class VoiceActivity {
  /** A stretch of speech is open. */
  speaking = false;
  /** When its first loud frame was. */
  startedAtMs = 0;
  /** Its latest loud frame. */
  lastLoudAtMs = 0;

  private levels: number[] = [];
  private noise = 0;
  private loudAt: number[] = [];

  push(rms: number, atMs: number): void {
    this.followNoise(rms, atMs);

    this.loudAt = this.loudAt.filter((t) => atMs - t < OPENING_WINDOW_MS);
    if (rms <= Math.max(QUIETEST_SPEECH, ABOVE_NOISE * this.noise)) return;

    this.loudAt.push(atMs);
    if (!this.speaking && this.loudAt.length >= FRAMES_TO_OPEN) {
      this.speaking = true;
      this.startedAtMs = this.loudAt[0];
    }
    if (this.speaking) this.lastLoudAtMs = atMs;
  }

  /** Ends the open stretch. The next loud frames start a new one. */
  close(): void {
    this.speaking = false;
    this.loudAt = [];
  }

  /**
   * The noise level is held while someone speaks, or loud talk without a gap would
   * itself become the noise. It can't be held for ever: a fan that starts up opens
   * a stretch too, and only following it ends that stretch again.
   */
  private followNoise(rms: number, atMs: number): void {
    this.levels.push(rms);
    if (this.levels.length > NOISE_WINDOW_FRAMES) this.levels.shift();
    if (this.speaking && atMs - this.startedAtMs <= HOLD_NOISE_MS) return;
    this.noise = Math.min(...this.levels);
  }
}
