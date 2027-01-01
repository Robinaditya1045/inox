const HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

/** Packs recorded frames into a 16-bit mono WAV file. */
export function encodeWav(frames: Float32Array[], rate: number): Blob {
  const samples = frames.reduce((sum, frame) => sum + frame.length, 0);
  const dataBytes = samples * BYTES_PER_SAMPLE;
  const view = new DataView(new ArrayBuffer(HEADER_BYTES + dataBytes));

  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(at + i, value.charCodeAt(i));
    }
  };
  text(0, "RIFF");
  view.setUint32(4, HEADER_BYTES - 8 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true); // size of this part
  view.setUint16(20, 1, true); // plain samples, not compressed
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * BYTES_PER_SAMPLE, true);
  view.setUint16(32, BYTES_PER_SAMPLE, true);
  view.setUint16(34, 8 * BYTES_PER_SAMPLE, true);
  text(36, "data");
  view.setUint32(40, dataBytes, true);

  let at = HEADER_BYTES;
  for (const frame of frames) {
    for (const sample of frame) {
      const level = Math.max(-1, Math.min(1, sample));
      view.setInt16(at, level < 0 ? level * 0x8000 : level * 0x7fff, true);
      at += BYTES_PER_SAMPLE;
    }
  }
  return new Blob([view.buffer as ArrayBuffer], { type: "audio/wav" });
}
