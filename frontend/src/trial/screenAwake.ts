type Page = EventTarget & Pick<Document, "visibilityState">;

/**
 * Keeps the screen on. Nobody touches it during the trial, so a phone would lock
 * within a minute. `on` has to come from a tap: an iPhone refuses anything later,
 * such as after a download.
 */
export function screenAwake(wakeLock: WakeLock | undefined, page: Page) {
  let wanted = false;
  let asking = false;
  let lock: WakeLockSentinel | null = null;

  const ask = async () => {
    const isHeld = lock && !lock.released;
    if (!wakeLock || !wanted || asking || isHeld) return;
    if (page.visibilityState !== "visible") return;
    asking = true;
    try {
      lock = await wakeLock.request("screen");
      if (!wanted) await lock.release();
    } catch {
      // Low on battery, or not from a tap. The next tap may do better.
    }
    asking = false;
  };
  const events = ["visibilitychange", "pointerup"];

  return {
    on: () => {
      wanted = true;
      events.forEach((event) => page.addEventListener(event, ask));
      void ask();
    },
    off: () => {
      wanted = false;
      events.forEach((event) => page.removeEventListener(event, ask));
      void lock?.release();
    },
  };
}
