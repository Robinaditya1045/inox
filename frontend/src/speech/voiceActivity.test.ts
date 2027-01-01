import { expect, it } from "vitest";
import { VoiceActivity } from "./voiceActivity";

/** Plays 20 ms frames at one level and returns when the last one ended. */
function feed(va: VoiceActivity, from: number, frames: number, rms: number) {
  for (let i = 1; i <= frames; i += 1) va.push(rms, from + i * 20);
  return from + frames * 20;
}

it("opens after three loud frames and dates it from the first", () => {
  const va = new VoiceActivity();
  const t = feed(va, 0, 50, 0.002);
  feed(va, t, 2, 0.2);
  expect(va.speaking).toBe(false);
  feed(va, t + 40, 1, 0.2);
  expect(va.speaking).toBe(true);
  expect(va.startedAtMs).toBe(t + 20);
});

it("doesn't take a click for speech", () => {
  const va = new VoiceActivity();
  let t = feed(va, 0, 50, 0.002);
  t = feed(va, t, 1, 0.5);
  feed(va, t, 20, 0.002);
  expect(va.speaking).toBe(false);
});

it("gets used to a steady hum, and still hears speech over it", () => {
  const va = new VoiceActivity();
  const t = feed(va, 0, 200, 0.015);
  expect(va.speaking).toBe(false);
  feed(va, t, 5, 0.2);
  expect(va.speaking).toBe(true);
});

it("takes 5 seconds of steady loud talk for talk, not for noise", () => {
  const va = new VoiceActivity();
  let t = feed(va, 0, 50, 0.002);
  t = feed(va, t, 250, 0.2);
  expect(va.lastLoudAtMs).toBe(t);
});

it("isn't held open for ever by a fan that starts up", () => {
  const va = new VoiceActivity();
  let t = feed(va, 0, 50, 0.002);
  t = feed(va, t, 600, 0.05);
  expect(t - va.lastLoudAtMs).toBeGreaterThan(500);
});

it("stays open across a short gap and remembers the last loud frame", () => {
  const va = new VoiceActivity();
  let t = feed(va, 0, 50, 0.002);
  t = feed(va, t, 10, 0.2);
  feed(va, t, 8, 0.002);
  expect(va.speaking).toBe(true);
  expect(va.lastLoudAtMs).toBe(t);
});
