import { expect, it } from "vitest";
import { WavRecorder } from "./wav";

it("writes 16-bit mono sound a player can open", async () => {
  const recorder = new WavRecorder(16000, 60);
  recorder.add(Float32Array.of(0, 1));
  recorder.add(Float32Array.of(-1, 2)); // louder than a file can hold
  const view = new DataView(await recorder.toBlob().arrayBuffer());
  const text = (at: number) =>
    String.fromCharCode(...new Uint8Array(view.buffer, at, 4));
  expect([text(0), text(8), text(36)]).toEqual(["RIFF", "WAVE", "data"]);
  expect(view.byteLength).toBe(44 + 8);
  expect([view.getUint32(24, true), view.getUint32(40, true)]).toEqual([
    16000, 8,
  ]);
  expect([44, 46, 48, 50].map((at) => view.getInt16(at, true))).toEqual([
    0, 32767, -32768, 32767,
  ]);
});

it("stops at its limit, so it always fits what the server takes", async () => {
  const recorder = new WavRecorder(100, 1);
  for (let i = 0; i < 20; i += 1) recorder.add(new Float32Array(10));
  expect(recorder.toBlob().size).toBe(44 + 100 * 2);
});

it("knows how much it has", () => {
  const recorder = new WavRecorder(1000, 1);
  recorder.add(new Float32Array(250));
  expect(recorder.recordedMs).toBe(250);
});
