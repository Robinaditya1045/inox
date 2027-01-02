import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DealerVoice, deviceVoice } from "./dealerVoice";

class FakeUtterance {
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  voice: unknown = null;
  lang = "";
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

const voice = (name: string, lang: string, localService = true) =>
  ({ name, lang, localService, default: false }) as SpeechSynthesisVoice;
const SAM = voice("Sam", "en-US");

function setUp(voices = [SAM]) {
  const said: string[] = [];
  let now: FakeUtterance | null = null;
  const synth = {
    getVoices: () => voices,
    speak: (u: FakeUtterance) => {
      said.push(u.text);
      now = u;
    },
    // As in a browser: what is cut off ends too, a little later.
    cancel: () => {
      const cut = now;
      now = null;
      if (cut) setTimeout(() => cut.onerror?.());
    },
  };
  const onDone = vi.fn();
  const dealer = new DealerVoice(
    synth as unknown as SpeechSynthesis,
    FakeUtterance as unknown as typeof SpeechSynthesisUtterance,
    onDone,
  );
  return {
    dealer,
    said,
    onDone,
    current: () => now,
    finish: () => {
      const ended = now;
      now = null;
      ended?.onend?.();
    },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => void vi.advanceTimersByTime(ms);

it("speaks with an English voice that is on this device", () => {
  const { dealer, current, finish, onDone } = setUp([
    voice("Anna", "de-DE"),
    voice("Cloud", "en-US", false),
    SAM,
  ]);
  dealer.say("Your turn.");
  expect(current()).toMatchObject({ text: "Your turn.", voice: SAM });
  expect(dealer.isTalking).toBe(true);
  finish();
  expect(dealer.isTalking).toBe(false);
  expect(onDone).toHaveBeenCalledTimes(1);
});

it("is silent, and knows it, if there is no such voice", () => {
  const voices = [voice("Cloud", "en-US", false)];
  const { dealer, said } = setUp(voices);
  dealer.say("Your turn.");
  const synth = { getVoices: () => voices } as unknown as SpeechSynthesis;
  expect(deviceVoice(synth)).toBeUndefined();
  expect(dealer.isTalking).toBe(false);
  expect(said).toEqual([]);
  expect(deviceVoice(undefined)).toBeUndefined();
});

it("drops what it was saying for something newer", () => {
  const { dealer, said, current } = setUp();
  dealer.say("Ben wins 20.");
  dealer.say("Your turn.");
  wait(10); // the first one reports its end
  expect(said).toEqual(["Ben wins 20.", "Your turn."]);
  expect(current()?.text).toBe("Your turn.");
  expect(dealer.isTalking).toBe(true);
  dealer.hush();
  expect(dealer.isTalking).toBe(false);
  expect(current()).toBeNull();
});

it("goes quiet when I speak, and waits until I have finished", () => {
  const { dealer, current } = setUp();
  dealer.say("Ben wins 20.");
  dealer.speaking(true);
  expect(current()).toBeNull();
  dealer.say("Your turn.");
  expect(current()).toBeNull();
  wait(2000);
  dealer.speaking(false);
  expect(current()?.text).toBe("Your turn.");
});

it("forgets what it was waiting to say when that is over", () => {
  const { dealer, said } = setUp();
  dealer.speaking(true);
  dealer.say("Your turn.");
  dealer.hush();
  dealer.speaking(false);
  expect(said).toEqual([]);
});

it("talks on once it has interrupted itself twice", () => {
  const { dealer, current } = setUp();
  for (let i = 0; i < 2; i += 1) {
    dealer.say("Your turn.");
    dealer.speaking(true); // its own voice, from the speakers
    wait(500); // and that stops as it does
    dealer.speaking(false);
    expect(current()).toBeNull();
  }
  expect(dealer.hearsItself).toBe(true);
  // My next command changes nothing about the speakers.
  dealer.speaking(true);
  dealer.speaking(false);
  dealer.understood();
  expect(dealer.hearsItself).toBe(true);
  dealer.say("Ben wins 20.");
  dealer.speaking(true);
  expect(current()?.text).toBe("Ben wins 20.");
  dealer.say("Your turn.");
  expect(current()?.text).toBe("Your turn.");
  // The talk key still stops it.
  dealer.hush();
  expect(current()).toBeNull();
});

it("goes quiet for me again once it has said something without hearing itself", () => {
  const { dealer, current, finish } = setUp();
  const word = () => {
    dealer.speaking(true);
    wait(300);
    dealer.speaking(false);
  };
  for (let i = 0; i < 2; i += 1) {
    dealer.say("Your turn.");
    word(); // "nice!", and I wear headphones
  }
  expect(dealer.hearsItself).toBe(true);
  // Somebody speaks over this one as well, so it proves nothing.
  dealer.say("Ben wins 20.");
  word();
  finish();
  expect(dealer.hearsItself).toBe(true);

  dealer.say("Your turn.");
  finish();
  expect(dealer.hearsItself).toBe(false);
  dealer.say("Ben wins 20.");
  dealer.speaking(true);
  expect(current()).toBeNull();
});

it("doesn't take me for itself when I go on, or say a command", () => {
  const { dealer } = setUp();
  for (let i = 0; i < 4; i += 1) {
    dealer.say("Your turn.");
    dealer.speaking(true);
    wait(i % 2 ? 500 : 1500);
    dealer.speaking(false);
    if (i === 3) dealer.understood();
  }
  expect(dealer.hearsItself).toBe(false);
  for (let i = 0; i < 3; i += 1) {
    dealer.say("Your turn.");
    dealer.speaking(true);
    wait(500);
    dealer.speaking(false);
    dealer.understood();
  }
  expect(dealer.hearsItself).toBe(false);
});
