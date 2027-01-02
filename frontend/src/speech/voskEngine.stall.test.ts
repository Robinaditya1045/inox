import { expect, it, vi } from "vitest";
import { loadVosk } from "./voskEngine";

it("gives up when the model neither loads nor fails", async () => {
  vi.useFakeTimers();
  class Model {
    on() {} // no "load" and no "error", as with a full disk or a download that went quiet
    terminate() {}
  }
  const settled = vi.fn();
  loadVosk([], { Model } as never).catch(settled);
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  vi.useRealTimers();
  expect(settled).toHaveBeenCalled();
});
