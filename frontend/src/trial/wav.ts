const HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

/**
 * Collects sound into a 16-bit mono WAV file. It keeps the samples in their final
 * size as they come, which is half of what the microphone delivers.
 */
export class WavRecorder {
  private readonly rate: number;
  private readonly maxSamples: number;
  private readonly chunks: Int16Array<ArrayBuffer>[] = [];
  private samples = 0;

  constructor(rate: number, maxSeconds: number) {
    this.rate = rate;
    this.maxSamples = rate * maxSeconds;
  }

  /** Keeps the frame, unless the recording is as long as it may get. */
  add(frame: Float32Array): void {
    if (this.samples + frame.length > this.maxSamples) return;
    this.samples += frame.length;
    this.chunks.push(
      Int16Array.from(frame, (sample) => {
        const level = Math.max(-1, Math.min(1, sample));
        return level < 0 ? level * 0x8000 : level * 0x7fff;
      }),
    );
  }

  /** How much there is so far. */
  get recordedMs(): number {
    return Math.round((this.samples / this.rate) * 1000);
  }

  toBlob(): Blob {
    const dataBytes = this.samples * BYTES_PER_SAMPLE;
    const header = new DataView(new ArrayBuffer(HEADER_BYTES));
    const text = (at: number, value: string) => {
      for (let i = 0; i < value.length; i += 1) {
        header.setUint8(at + i, value.charCodeAt(i));
      }
    };
    text(0, "RIFF");
    header.setUint32(4, HEADER_BYTES - 8 + dataBytes, true);
    text(8, "WAVE");
    text(12, "fmt ");
    header.setUint32(16, 16, true); // size of this part
    header.setUint16(20, 1, true); // plain samples, not compressed
    header.setUint16(22, 1, true); // mono
    header.setUint32(24, this.rate, true);
    header.setUint32(28, this.rate * BYTES_PER_SAMPLE, true);
    header.setUint16(32, BYTES_PER_SAMPLE, true);
    header.setUint16(34, 8 * BYTES_PER_SAMPLE, true);
    text(36, "data");
    header.setUint32(40, dataBytes, true);
    return new Blob([header, ...this.chunks], { type: "audio/wav" });
  }
}
