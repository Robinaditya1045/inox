import { expect, it, vi } from "vitest";
import { screenAwake } from "./screenAwake";

/** A phone: it grants the lock only from a tap or after an earlier grant, and takes it back when the page is hidden. */
function phone() {
  const page = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
  const held = new Set<object>();
  let tapped = false;
  let granted = false;
  const request = vi.fn(async () => {
    if (!tapped && !granted) throw new Error("NotAllowedError");
    granted = true;
    const lock = {
      get released() {
        return !held.has(lock);
      },
      release: async () => void held.delete(lock),
    };
    held.add(lock);
    return lock as WakeLockSentinel;
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return {
    page,
    wakeLock: { request } as unknown as WakeLock,
    settle,
    isAwake: () => held.size > 0,
    async tap(what: () => void) {
      tapped = true;
      what();
      tapped = false;
      await settle();
    },
    async show(visible: boolean) {
      page.visibilityState = visible ? "visible" : "hidden";
      if (!visible) held.clear();
      page.dispatchEvent(new Event("visibilitychange"));
      await settle();
    },
  };
}

it("keeps the screen on from the tap until it is told to stop", async () => {
  const { page, wakeLock, isAwake, tap } = phone();
  const awake = screenAwake(wakeLock, page);
  expect(isAwake()).toBe(false);
  await tap(awake.on);
  expect(isAwake()).toBe(true);
  awake.off();
  expect(isAwake()).toBe(false);
});

it("asks again when the page comes back, but not after it stopped", async () => {
  const { page, wakeLock, isAwake, tap, show } = phone();
  const awake = screenAwake(wakeLock, page);
  await tap(awake.on);
  await show(false);
  expect(isAwake()).toBe(false);
  await show(true);
  expect(isAwake()).toBe(true);
  awake.off();
  await show(false);
  await show(true);
  expect(isAwake()).toBe(false);
});

it("tries again on the next tap when it was refused", async () => {
  const { page, wakeLock, isAwake, tap, settle } = phone();
  const awake = screenAwake(wakeLock, page);
  awake.on(); // not from a tap
  await settle();
  expect(isAwake()).toBe(false);
  await tap(() => page.dispatchEvent(new Event("pointerup")));
  expect(isAwake()).toBe(true);
  awake.off();
});

it("lets go of a lock that is granted after it stopped", async () => {
  const { page, wakeLock, isAwake, tap } = phone();
  const awake = screenAwake(wakeLock, page);
  await tap(() => {
    awake.on();
    awake.off();
  });
  expect(isAwake()).toBe(false);
});

it("does without where there is no such thing", () => {
  const awake = screenAwake(undefined, new EventTarget() as Document);
  expect(() => {
    awake.on();
    awake.off();
  }).not.toThrow();
});
