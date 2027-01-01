import { expect, it } from "vitest";
import { encodeWav } from "./wav";

it("writes 16-bit mono sound a player can open", async () => {
  const wav = encodeWav([Float32Array.of(0, 1), Float32Array.of(-1)], 16000);
  const view = new DataView(await wav.arrayBuffer());
  const text = (at: number) =>
    String.fromCharCode(...new Uint8Array(view.buffer, at, 4));
  expect([text(0), text(8), text(36)]).toEqual(["RIFF", "WAVE", "data"]);
  expect([view.getUint32(24, true), view.getUint32(40, true)]).toEqual([
    16000, 6,
  ]);
  expect([44, 46, 48].map((at) => view.getInt16(at, true))).toEqual([
    0, 32767, -32768,
  ]);
});
