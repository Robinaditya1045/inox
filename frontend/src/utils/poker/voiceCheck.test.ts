import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceCheck } from "./voiceCheck";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const PHRASES = ["Call", "Fold", "Raise to two hundred", "All in"];

function setUp() {
  const onView = vi.fn();
  const check = new VoiceCheck(onView);
  check.resume();
  const say = (text: string, confidence = 1) =>
    check.said({ text, words: [], confidence, tooLong: false });
  return { check, say, onView };
}
const wait = (ms: number) => void vi.advanceTimersByTime(ms);

describe("the voice check", () => {
  it("asks for four phrases, one after the other", () => {
    const { check, say, onView } = setUp();
    const asked: string[] = [];
    for (const phrase of PHRASES) {
      asked.push(check.view.phrase);
      say(phrase.toLowerCase());
    }
    expect(asked).toEqual(PHRASES);
    expect(onView).toHaveBeenCalledTimes(4);
    expect(check.view.result).toEqual({
      right: 4,
      sure: 0.95,
      isUnsafe: false,
      advice: [],
    });
  });

  it("lets me try each a second time, and says what it heard", () => {
    const { check, say } = setUp();
    say("cold");
    expect(check.view).toMatchObject({
      step: 1,
      phrase: "Call",
      hint: "Heard “cold”. Once more.",
    });
    say("call it"); // as good
    expect(check.view).toMatchObject({ step: 2, hint: null });
    say("call");
    say("[unk]");
    expect(check.view).toMatchObject({ step: 3, hint: null });
  });

  it("waits 8 seconds for each, but not while I speak", () => {
    const { check } = setUp();
    wait(7999);
    expect(check.view.hint).toBeNull();
    wait(1);
    expect(check.view.hint).toBe("I didn’t hear you. Once more.");
    wait(7000);
    check.speaking(true);
    wait(5000);
    expect(check.view.step).toBe(1);
    check.speaking(false);
    wait(8000);
    expect(check.view.step).toBe(2);
  });

  it("makes nothing of a cough", () => {
    const { check, say } = setUp();
    say("");
    expect(check.view).toMatchObject({ step: 1, hint: null });
  });

  it("steps aside while it is my turn", () => {
    const { check } = setUp();
    check.pause();
    wait(60_000);
    expect(check.view.step).toBe(1);
    check.resume();
    wait(8000);
    expect(check.view.hint).not.toBeNull();
  });

  it("ends early when there is nothing to hear at all", () => {
    const { check } = setUp();
    wait(16_000);
    expect(check.view.step).toBe(2);
    wait(8000);
    expect(check.view.result).toMatchObject({
      right: 0,
      sure: 0.95,
      // That was the microphone, and says nothing about the voice.
      isUnsafe: false,
    });
    expect(check.view.result?.advice).toEqual([
      "No sound of you got through. Check which microphone your browser uses, and that it isn’t switched off.",
    ]);
  });

  it("suggests other words for what it missed", () => {
    const { check, say } = setUp();
    say("call");
    for (const text of ["hold", "hold", "raise to a hundred", "raise", "owl"]) {
      say(text);
    }
    say("owl");
    expect(check.view.result).toMatchObject({
      right: 1,
      isUnsafe: true,
      advice: [
        "I’ll ask before each of your moves. You can change that in the voice settings.",
        "For “fold”, try “I’m out”.",
        "For a raise, try the amount without “to”: “raise two hundred”.",
        "For “all in”, try “I’m all in”.",
      ],
    });
  });

  it.each([
    [[1, 0.93, 0.97, 1], 0.93],
    [[1, 0.5, 1, 1], 0.8],
    [[1, 1, 1, 1], 0.95],
  ])("needs to be as sure as it was: %j means %d", (sures, sure) => {
    const { check, say } = setUp();
    PHRASES.forEach((phrase, i) => say(phrase.toLowerCase(), sures[i]));
    expect(check.view.result?.sure).toBe(sure);
  });

  it("doesn't trust a voice whose call it takes for a fold, even once", () => {
    const { check, say } = setUp();
    say("fold");
    for (const phrase of PHRASES) say(phrase.toLowerCase());
    expect(check.view.result).toMatchObject({
      right: 4,
      isUnsafe: true,
      advice: [
        "I’ll ask before each of your moves. You can change that in the voice settings.",
      ],
    });
  });

  it("lets a mix-up pass that it would have asked about anyway", () => {
    const { check, say } = setUp();
    say("fold", 0.7);
    for (const phrase of PHRASES) say(phrase.toLowerCase());
    expect(check.view.result?.isUnsafe).toBe(false);
  });

  it("does nothing once it is stopped", () => {
    const { check, say, onView } = setUp();
    check.pause();
    say("call");
    wait(60_000);
    expect(onView).not.toHaveBeenCalled();
  });
});
