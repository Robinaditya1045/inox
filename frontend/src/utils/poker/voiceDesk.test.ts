import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpeechEngine } from "../../speech/engine";
import type { Frame } from "../../speech/listenerCore";
import type {
  MoveListener,
  MoveListenerOptions,
} from "../../speech/moveListener";
import type { GameState } from "../../types/game";
import type { PendingMove } from "./outbox";
import { sampleHand, sampleState } from "./sampleTable";
import { type DeskSettings, type Engines, VoiceDesk } from "./voiceDesk";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => void vi.advanceTimersByTime(ms);

const mine = (turn = 1) => sampleState({ hand: sampleHand({ turn }) });
const theirs = (turn = 2) =>
  sampleState({
    hand: sampleHand({ turn, actor: 1 }),
    me: { ...sampleState().me, options: null },
  });
const named = (name: string) => ({ name }) as unknown as SpeechEngine;
const engines = Object.fromEntries(
  ["turn", "question", "amount", "after", "key", "check"].map((name) => [
    name,
    named(name),
  ]),
) as unknown as Engines;

class FakeListener implements MoveListener {
  static all: FakeListener[] = [];
  using: SpeechEngine | null;
  calls: string[] = [];
  readonly options: MoveListenerOptions;
  constructor(options: MoveListenerOptions) {
    this.options = options;
    this.using = options.engine;
    FakeListener.all.push(this);
  }
  use = (engine: SpeechEngine | null) => void (this.using = engine);
  drop = (what = "so far") => void this.calls.push(`drop ${what}`);
  restart = () => void this.calls.push("restart");
  finish = () => void this.calls.push("finish");
  wake = () => void this.calls.push("wake");
  stop = () => void this.calls.push("stop");
  get list() {
    return (this.using as unknown as { name: string } | null)?.name ?? null;
  }
  frame = () => this.options.onFrame({} as Frame);
}

function setUp(first: GameState = theirs(), settings = {}) {
  FakeListener.all = [];
  const game = {
    act: vi.fn(),
    confirm: vi.fn(),
    cancel: vi.fn(),
    hold: vi.fn(),
    release: vi.fn(),
    show: vi.fn(),
    sitOut: vi.fn(),
    speaking: vi.fn(),
    countVoice: vi.fn(),
  };
  const said: string[] = [];
  const dealer = {
    isTalking: false,
    hearsItself: false,
    say: (text: string) => void said.push(text),
    hush: () => void said.push("(quiet)"),
    speaking: vi.fn(),
    understood: vi.fn(),
  };
  let dealerDone = () => {};
  const onChecked = vi.fn();
  const desk = new VoiceDesk({
    game: () => game,
    dealer: (onDone) => {
      dealerDone = onDone;
      return dealer;
    },
    startListener: (options) => new FakeListener(options),
    onChecked,
    onView: () => {},
  });
  const standard: DeskSettings = {
    isOn: true,
    isMuted: false,
    isOnline: true,
    holdOnly: false,
    style: "pause",
    sure: 0.95,
    hasDealer: true,
  };
  desk.set({ ...standard, ...settings });
  const show = (state: GameState, pending: PendingMove | null = null) =>
    desk.shown(state, performance.now(), pending);
  show(first);
  const stream = {} as MediaStream;
  desk.hear(stream, engines);
  const mic = () => FakeListener.all.at(-1)!;
  const say = (text: string, beganAt = performance.now()) => {
    const by = mic().using;
    mic().options.onSpeaking?.(true);
    mic().options.onSpeaking?.(false);
    if (!by) return;
    const words = text
      .split(" ")
      .map((word) => ({ word, confidence: 1, seconds: 0.3 }));
    mic().options.onUtterance(
      {
        text,
        words,
        confidence: 1,
        spokeFromMs: 0,
        spokeUntilMs: 0,
        tooLong: false,
        delayMs: 0,
        beganAt,
      },
      by,
    );
  };
  return {
    desk,
    game,
    dealer,
    said,
    show,
    mic,
    say,
    stream,
    onChecked,
    dealerDone: () => dealerDone(),
    set: (rest: Partial<DeskSettings>) => desk.set({ ...standard, ...rest }),
  };
}

describe("the microphone", () => {
  it("is given the words that count now, and none while people talk", () => {
    const { desk, show, mic } = setUp();
    expect(mic().list).toBeNull();
    show(mine(3));
    expect(mic().list).toBe("turn");
    desk.askAmount();
    expect(mic().list).toBe("amount");
    desk.closeAmount();
    show(theirs(4));
    expect(mic().list).toBeNull();
    desk.key(true);
    expect(mic().list).toBe("key");
    expect(mic().calls).toEqual(["restart"]);
    desk.key(false);
    wait(300);
    expect(mic().calls).toEqual(["restart", "finish"]);
  });

  it("listens for the amount as soon as I have said “raise”", () => {
    const { show, mic, say } = setUp();
    show(mine(3));
    say("raise");
    expect(mic().list).toBe("amount");
  });

  it("starts with the right words when it comes in the middle of my turn", () => {
    const { desk, show, mic, stream } = setUp();
    show(mine(3));
    desk.hear(null, engines);
    expect(mic().calls).toEqual(["stop"]);
    desk.hear(stream, null);
    expect(FakeListener.all).toHaveLength(1);
    desk.hear(stream, engines);
    expect(FakeListener.all).toHaveLength(2);
    expect(mic().list).toBe("turn");
    desk.hear(stream, engines); // nothing new
    expect(FakeListener.all).toHaveLength(2);
  });

  it("is noticed when no sound comes from it, and when it is back", () => {
    const { desk, mic } = setUp();
    wait(1000);
    mic().frame();
    wait(1000);
    expect(desk.view.hasSound).toBe(true);
    wait(1000);
    expect(desk.view.hasSound).toBe(false);
    mic().frame();
    wait(500);
    expect(desk.view.hasSound).toBe(true);
  });

  it("shows when I am speaking", () => {
    const { desk, mic } = setUp();
    mic().options.onSpeaking?.(true);
    expect(desk.view.isSpeaking).toBe(true);
    desk.hear(null, engines);
    expect(desk.view.isSpeaking).toBe(false);
  });
});

it("hands my words to the table, and the table's wishes to the game", () => {
  const { say, show, game, dealer, mic } = setUp();
  show(mine(3));
  say("raise to two hundred");
  expect(game.act).toHaveBeenCalledWith(
    { kind: "raise", to: 200 },
    "voice",
    expect.objectContaining({ style: "pause" }),
  );
  expect(dealer.understood).toHaveBeenCalledTimes(1);
  say("[unk]");
  expect(dealer.understood).toHaveBeenCalledTimes(1);
  // The clock has run down, and I am in the middle of a command.
  show({
    ...mine(3),
    clock: { seat: 0, left_ms: 500, of_ms: 30_000, bank_ms: 0 },
  });
  mic().options.onSpeaking?.(true);
  mic().options.onPartial?.("raise to");
  expect(game.speaking).toHaveBeenCalledTimes(1);
});

describe("the dealer", () => {
  it("says when it is my turn, and stops when I have moved", () => {
    const { said, show } = setUp();
    show(mine(3));
    show(theirs(4));
    expect(said).toEqual(["Your turn. 10 to call.", "(quiet)"]);
  });

  it("asks what the table asks about my words, its own way", () => {
    const { said, show } = setUp();
    show(mine(3));
    const move: PendingMove = {
      action: { kind: "raise", to: 800 },
      hand: 1,
      turn: 3,
      source: "voice",
      mode: "ask",
      question: "Raise to 800? That’s more than half your chips.",
      aloud: "That costs 800. Are you sure?",
    };
    show(mine(3), move);
    show(mine(3), move);
    show(mine(3), { ...move, source: "button" });
    expect(said.slice(1)).toEqual(["That costs 800. Are you sure?"]);
  });

  it("gives answers, and is quiet while the talk key is held down", () => {
    const { said, desk, say } = setUp();
    desk.key(true);
    say("what's the pot");
    expect(said).toEqual(["(quiet)", "The pot is 15."]);
  });

  it("can be turned off", () => {
    const { said, show, set, desk, say } = setUp(theirs());
    set({ hasDealer: false });
    said.length = 0;
    show(mine(3));
    desk.key(true);
    say("what's the pot");
    expect(said.filter((text) => text !== "(quiet)")).toEqual([]);
    expect(desk.view.voice.note).toBe("The pot is 15.");
  });

  it("knows when I speak", () => {
    const { dealer, mic } = setUp();
    mic().options.onSpeaking?.(true);
    expect(dealer.speaking).toHaveBeenLastCalledWith(true);
  });

  it("drops what the microphone heard of it, so that my answer stands alone", () => {
    const { dealer, dealerDone, mic } = setUp();
    dealer.hearsItself = true;
    dealerDone();
    expect(mic().calls).toEqual([]);
    mic().options.onSpeaking?.(true);
    dealerDone();
    expect(mic().calls).toEqual(["drop sentence"]);
    dealer.hearsItself = false;
    dealerDone();
    expect(mic().calls).toHaveLength(1);
  });
});

describe("the voice check", () => {
  it("has words of its own, and tells how sure to be", () => {
    const { desk, mic, say, onChecked, game } = setUp();
    desk.startCheck();
    expect(mic().list).toBe("check");
    expect(desk.view.check).toMatchObject({ step: 1, phrase: "Call" });
    for (const text of ["call", "fold", "raise to two hundred", "all in"]) {
      say(text);
    }
    expect(desk.view.check?.result?.right).toBe(4);
    expect(onChecked).toHaveBeenCalledExactlyOnceWith(0.95, "pause");
    expect(mic().list).toBeNull();
    desk.closeCheck();
    expect(desk.view.check).toBeNull();
    expect(game.act).not.toHaveBeenCalled();
  });

  it("steps aside on my turn, and its words are never a move", () => {
    const { desk, mic, show, game } = setUp();
    desk.startCheck();
    const { options } = mic();
    const beganAt = performance.now();
    options.onSpeaking?.(true);
    wait(200);
    show(mine(3)); // just as I say "call" for the check
    options.onSpeaking?.(false);
    options.onUtterance(
      {
        text: "call",
        words: [{ word: "call", confidence: 1, seconds: 0.3 }],
        confidence: 1,
        spokeFromMs: 0,
        spokeUntilMs: 0,
        tooLong: false,
        delayMs: 0,
        beganAt,
      },
      engines.check,
    );
    expect(game.act).not.toHaveBeenCalled();
    expect(desk.view).toMatchObject({ isCheckPaused: true });
    expect(mic().list).toBe("turn");
    wait(60_000);
    expect(desk.view.check?.step).toBe(1);
    show(theirs(4));
    expect(mic().list).toBe("check");
    expect(desk.view).toMatchObject({ isCheckPaused: false });
  });

  it("has every move asked about if it goes badly, until it goes well", () => {
    const { desk, say, onChecked, set } = setUp(theirs(), { style: "now" });
    desk.startCheck();
    for (let i = 0; i < 8; i++) say("fold");
    expect(onChecked).toHaveBeenLastCalledWith(0.95, "ask");
    set({ style: "ask" });
    desk.startCheck();
    for (let i = 0; i < 8; i++) say("fold");
    expect(onChecked).toHaveBeenLastCalledWith(0.95, "ask");
    desk.startCheck();
    for (const text of ["call", "fold", "raise to two hundred", "all in"]) {
      say(text);
    }
    expect(onChecked).toHaveBeenLastCalledWith(0.95, "now");
  });

  it("leaves it at always asking for people who chose that", () => {
    const { desk, say, onChecked } = setUp(theirs(), { style: "ask" });
    desk.startCheck();
    for (const text of ["call", "fold", "raise to two hundred", "all in"]) {
      say(text);
    }
    expect(onChecked).toHaveBeenLastCalledWith(0.95, "ask");
  });

  it("can be skipped, and is over when voice is turned off", () => {
    const { desk, mic, onChecked, set } = setUp();
    desk.startCheck();
    desk.closeCheck();
    expect(mic().list).toBeNull();
    desk.startCheck();
    set({ isOn: false });
    expect(desk.view.check).toBeNull();
    expect(onChecked).not.toHaveBeenCalled();
  });
});

it("stops everything", () => {
  const { desk, mic, said } = setUp();
  desk.startCheck();
  desk.stop();
  wait(60_000);
  expect(mic().calls).toEqual(["stop"]);
  expect(said).toEqual(["(quiet)"]);
});
