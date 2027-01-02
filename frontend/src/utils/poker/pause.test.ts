import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Pause } from "./pause";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("runs something after a moment, unless it is stopped", () => {
  const then = vi.fn();
  const pause = new Pause();
  pause.start(700, then);
  expect(pause.isRunning).toBe(true);
  vi.advanceTimersByTime(699);
  expect(then).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(then).toHaveBeenCalledTimes(1);
  expect(pause.isRunning).toBe(false);

  pause.start(700, then);
  pause.stop();
  vi.advanceTimersByTime(5000);
  expect(then).toHaveBeenCalledTimes(1);
});

it("waits while it is held, and then for the rest", () => {
  const then = vi.fn();
  const pause = new Pause();
  pause.start(700, then);
  vi.advanceTimersByTime(500);
  pause.hold();
  vi.advanceTimersByTime(1900);
  pause.hold();
  pause.release();
  vi.advanceTimersByTime(199);
  expect(then).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(then).toHaveBeenCalledTimes(1);
});

it("is held for 2 seconds at most, and only while it runs", () => {
  const then = vi.fn();
  const pause = new Pause();
  pause.hold();
  pause.release();
  pause.start(700, then);
  pause.hold();
  vi.advanceTimersByTime(2699);
  expect(then).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(then).toHaveBeenCalledTimes(1);
});
