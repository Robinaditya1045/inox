import { expect, it } from "vitest";
import { Framer } from "./framer";
import type { Frame } from "./listenerCore";

it.each([48000, 44100])(
  "cuts %i Hz sound into 20 ms frames at 16 kHz",
  (rate) => {
    const frames: Frame[] = [];
    const framer = new Framer(rate, (frame) => frames.push(frame));
    const tone = Float32Array.from(
      { length: rate },
      (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate),
    );
    for (let i = 0; i < tone.length; i += 128) {
      framer.push(tone.subarray(i, i + 128), ((i + 128) / rate) * 1000);
    }
    expect(frames).toHaveLength(50);
    expect(frames[0].samples).toHaveLength(320);
    expect(Math.abs(frames[10].rms - 0.5 / Math.SQRT2)).toBeLessThan(0.02);
    expect(Math.abs(frames[9].atMs - 200)).toBeLessThan(1);
  },
);
