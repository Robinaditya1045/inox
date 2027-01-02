import type { Frame } from "./listenerCore";

const FRAME_SECONDS = 0.02;
/** 20 ms at 16 kHz. */
const FRAME_SAMPLES = 320;

/** Cuts sound at the device's own rate into 20 ms frames at 16 kHz. */
export class Framer {
  private readonly inputRate: number;
  private readonly onFrame: (frame: Frame) => void;
  /** One frame's worth of sound at the device's rate, filling up. */
  private readonly pending: Float32Array;
  private filled = 0;

  constructor(inputRate: number, onFrame: (frame: Frame) => void) {
    this.inputRate = inputRate;
    this.onFrame = onFrame;
    this.pending = new Float32Array(Math.round(inputRate * FRAME_SECONDS));
  }

  /** `blockEndMs` is when the block's last sample was captured. */
  push(block: Float32Array, blockEndMs: number): void {
    let at = 0;
    while (at < block.length) {
      const end = Math.min(
        block.length,
        at + this.pending.length - this.filled,
      );
      this.pending.set(block.subarray(at, end), this.filled);
      this.filled += end - at;
      at = end;
      if (this.filled < this.pending.length) return;

      this.filled = 0;
      const stillToComeMs = ((block.length - at) / this.inputRate) * 1000;
      this.onFrame(toFrame(this.pending, blockEndMs - stillToComeMs));
    }
  }
}

/** Averages the samples that fall in each step, which also softens what 16 kHz can't hold. */
function toFrame(sound: Float32Array, atMs: number): Frame {
  const samples = new Float32Array(FRAME_SAMPLES);
  const step = sound.length / FRAME_SAMPLES;
  let energy = 0;
  for (let i = 0; i < FRAME_SAMPLES; i += 1) {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j += 1) sum += sound[j];
    samples[i] = sum / (to - from);
    energy += samples[i] * samples[i];
  }
  return { samples, rms: Math.sqrt(energy / FRAME_SAMPLES), atMs };
}
