import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "../../types/game";
import { Outbox } from "./outbox";
import { sampleHand, sampleState } from "./sampleTable";
import type { Situation } from "./spoken";
import { TableVoice, type VoiceSettings, type VoiceView } from "./tableVoice";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const mine = (turn = 1, rest: Partial<GameState> = {}) =>
  sampleState({ hand: sampleHand({ turn }), ...rest });
const theirs = (turn = 2, rest: Partial<GameState> = {}) =>
  sampleState({
    hand: sampleHand({ turn, actor: 1 }),
    me: { ...sampleState().me, options: null },
    ...rest,
  });
const over = (number = 1) =>
  sampleState({
    hand: sampleHand({ number, stage: "over", actor: -1 }),
    me: { ...sampleState().me, options: null, can_show: true },
  });
/** A clock with this much left, time bank and all. */
const clock = (left_ms: number, bank_ms = 0) => ({
  clock: { seat: 0, left_ms, of_ms: 30_000, bank_ms },
});

/** The table's ear with the real outbox behind it, and words in place of a microphone. */
function setUp(first: GameState = mine(), settings = {}) {
  const sent: string[] = [];
  const calls: string[] = [];
  const views: VoiceView[] = [];
  let state = first;
  let at = performance.now();
  const outbox = new Outbox({
    send: (payload) => {
      const { action, to } = payload as { action: string; to?: number };
      sent.push(to ? `${action} ${to}` : action);
      return true;
    },
    onChange: () => voice.shown(state, at, outbox.pending),
  });
  const note = (name: string) => (what?: unknown) =>
    void calls.push(what === undefined ? name : `${name} ${String(what)}`);
  const voice = new TableVoice({
    act: (action, how) => outbox.act(action, "voice", how),
    confirm: () => outbox.confirm(),
    cancel: () => outbox.cancel(),
    hold: () => outbox.hold(),
    release: () => outbox.release(),
    show: note("show"),
    sitOut: note("sit out"),
    needTime: note("need time"),
    count: note("count"),
    tell: note("tell"),
    restart: note("restart"),
    finish: note("finish"),
    onView: (view) => views.push(view),
  });
  const standard: VoiceSettings = {
    isOn: true,
    isMuted: false,
    isOnline: true,
    holdOnly: false,
    style: "pause",
    sure: 0.95,
  };
  const set = (rest: Partial<VoiceSettings>) =>
    voice.set({ ...standard, ...settings, ...rest });
  const show = (next: GameState) => {
    state = next;
    at = performance.now();
    outbox.shown(next);
    voice.shown(next, at, outbox.pending);
  };
  set({});
  show(first);

  /** Says something 0.4 s long, and the engine has it 0.3 s later. */
  const say = (
    text: string,
    {
      sure = 1,
      within = voice.view.situation as Situation,
      beganAt = performance.now(),
    } = {},
  ) => {
    voice.speaking(true);
    vi.advanceTimersByTime(400);
    voice.partial(text);
    voice.speaking(false);
    vi.advanceTimersByTime(300);
    const words = text
      .split(" ")
      .filter(Boolean)
      .map((word) => ({ word, confidence: sure, seconds: 0.3 }));
    return voice.said(
      { text, words, confidence: sure, tooLong: false, beganAt },
      within,
    );
  };
  const counts = () =>
    calls.filter((c) => c.startsWith("count")).map((c) => c.slice(6));
  const told = () =>
    calls.filter((c) => c.startsWith("tell")).map((c) => c.slice(5));
  return { voice, outbox, sent, calls, counts, told, views, set, show, say };
}
const wait = (ms: number) => void vi.advanceTimersByTime(ms);

describe("what the table listens for", () => {
  it("is my move, and then nothing until my next turn", () => {
    const { voice, show, outbox } = setUp(theirs());
    expect(voice.view.situation).toBe("talk");
    show(mine(3));
    expect(voice.view.situation).toBe("turn");
    outbox.act({ kind: "call" }, "button");
    expect(voice.view.situation).toBe("talk");
    show(theirs(4));
    expect(voice.view.situation).toBe("talk");
  });

  it("leaves the raise panel alone when I don't play by voice", () => {
    const { voice, set } = setUp();
    set({ isOn: false });
    voice.askAmount();
    expect(voice.view.asksAmount).toBe(false);
  });

  it("is an answer while it asks something, and an amount after “Raise”", () => {
    const { voice, outbox } = setUp();
    outbox.act({ kind: "all-in" }, "button");
    expect(voice.view.situation).toBe("question");
    outbox.cancel();
    voice.askAmount();
    expect(voice.view).toMatchObject({ situation: "amount", asksAmount: true });
    voice.closeAmount();
    expect(voice.view).toMatchObject({ situation: "turn", asksAmount: false });
  });

  it("is showing my cards after a hand, until I have said no to that", () => {
    const { voice, show, say } = setUp(over());
    expect(voice.view.situation).toBe("after");
    say("muck");
    expect(voice.view).toMatchObject({ situation: "talk", mucked: 1 });
    show(over(2));
    expect(voice.view.situation).toBe("after");
  });

  it("is nothing while voice is off, offline, muted or waiting after a restart", () => {
    const { voice, set, show } = setUp();
    for (const rest of [
      { isOn: false },
      { isOnline: false },
      { isMuted: true },
      { holdOnly: true },
    ]) {
      set(rest);
      expect(voice.view.situation).toBe("talk");
    }
    set({});
    show(mine(1, { frozen: { left_ms: 1000, missing: ["Ben"] } }));
    expect(voice.view.situation).toBe("talk");
  });

  it("is everything while the talk key is held, muted or not", () => {
    const { voice, set, show, outbox } = setUp(theirs());
    for (const rest of [{}, { isMuted: true }, { holdOnly: true }]) {
      set(rest);
      voice.key(true);
      expect(voice.view).toMatchObject({ situation: "key", isHeld: true });
      voice.key(false);
      expect(voice.view).toMatchObject({ situation: "talk", isHeld: false });
    }
    show(mine(3));
    voice.key(true);
    expect(voice.view.situation).toBe("key");
    outbox.act({ kind: "all-in" }, "button");
    expect(voice.view.situation).toBe("question");
    set({ isOn: false });
    expect(voice.view).toMatchObject({ situation: "talk", isHeld: false });
  });

  it("tells of a change once", () => {
    const { voice, views, show } = setUp();
    const before = views.length;
    show(mine(1, { watching: 2 }));
    voice.speaking(true);
    voice.speaking(false);
    expect(views).toHaveLength(before);
  });
});

describe("a spoken move", () => {
  it("goes 0.7 seconds after it was understood", () => {
    const { sent, say, counts } = setUp();
    say("raise to two hundred");
    wait(699);
    expect(sent).toEqual([]);
    wait(1);
    expect(sent).toEqual(["raise 200"]);
    expect(counts()).toEqual(["understood"]);
  });

  it("goes as I have chosen", () => {
    const { sent, say, set } = setUp();
    set({ style: "now" });
    say("call");
    expect(sent).toEqual(["call"]);
  });

  it("is taken back with a “no” that starts within the pause", () => {
    const { sent, say, counts, outbox } = setUp();
    say("call");
    wait(600);
    say("no");
    expect(outbox.pending).toBeNull();
    wait(5000);
    expect(sent).toEqual([]);
    expect(counts()).toEqual(["cancelled"]);
  });

  it("waits while I say something else, and then goes", () => {
    const { sent, say } = setUp();
    say("call");
    wait(600);
    say("[unk] [unk]");
    expect(sent).toEqual([]);
    wait(100);
    expect(sent).toEqual(["call"]);
  });

  it("waits too if I was speaking again before it was understood", () => {
    const { sent, voice, say } = setUp();
    say("call");
    voice.speaking(true);
    say("fold");
    voice.speaking(true); // “…no, wait”
    wait(1500);
    expect(sent).toEqual([]);
    voice.speaking(false);
  });

  it("doesn't wait for talk when nobody listens for a “no”", () => {
    const { sent, voice, say } = setUp(mine(), { holdOnly: true });
    voice.key(true);
    say("call");
    voice.key(false);
    voice.speaking(true); // somebody else in the room
    wait(700);
    expect(sent).toEqual(["call"]);

    const muted = setUp();
    muted.say("call");
    muted.set({ isMuted: true });
    muted.voice.speaking(true);
    wait(700);
    expect(muted.sent).toEqual(["call"]);
  });

  it("is replaced by another one, which counts the first as cancelled", () => {
    const { sent, say, counts } = setUp();
    say("fold");
    say("call");
    wait(700);
    expect(sent).toEqual(["call"]);
    expect(counts()).toEqual(["cancelled", "understood"]);
  });

  it("doesn't hold up a move from the keys", () => {
    const { sent, voice, outbox } = setUp();
    outbox.act({ kind: "call" }, "key");
    voice.speaking(true);
    wait(700);
    expect(sent).toEqual(["call"]);
  });

  it("is told from talk, which the dealer wants to know", () => {
    const { say, show } = setUp();
    expect(say("[unk] [unk]")).toBe(false);
    expect(say("check")).toBe(true); // understood, and not possible
    expect(say("call")).toBe(true);
    show(theirs(2));
    expect(say("call", { within: "turn" })).toBe(false);
  });

  it("counts from 0.3 seconds before my turn, and not from earlier", () => {
    const { sent, say, show } = setUp(theirs());
    wait(1000);
    show(mine(3));
    const turn = performance.now();
    say("fold", { beganAt: turn - 301 });
    wait(1000);
    expect(sent).toEqual([]);
    say("call", { beganAt: turn - 300 });
    wait(1000);
    expect(sent).toEqual(["call"]);
  });

  it("is never one that was said for the turn before", () => {
    const { sent, voice, say, show } = setUp();
    const before = performance.now();
    wait(2000);
    show(theirs(2));
    show(mine(3));
    say("fold", { within: "turn", beganAt: before });
    wait(1000);
    expect(sent).toEqual([]);
    expect(voice.view.note).toBeNull();
  });

  it("is explained if it isn't allowed, until I do something", () => {
    const { voice, say, told, sent } = setUp();
    say("check");
    expect(voice.view.note).toBe("There’s 10 to call.");
    expect(told()).toEqual(["There’s 10 to call."]);
    say("call");
    expect(voice.view.note).toBeNull();
    wait(700);
    expect(sent).toEqual(["call"]);
  });

  it("is asked about if it wasn't clear, and a plain yes is enough", () => {
    const { say, outbox, sent, counts } = setUp();
    say("call", { sure: 0.8 });
    expect(outbox.pending?.question).toBe("Did you say call 10?");
    wait(5000);
    say("yes");
    expect(sent).toEqual(["call"]);
    expect(counts()).toEqual(["understood"]);
  });

  it("needs “confirm” for all my chips", () => {
    const { say, sent } = setUp();
    say("all in");
    say("yes");
    expect(sent).toEqual([]);
    say("confirm");
    expect(sent).toEqual(["all-in"]);
  });

  it("isn't confirmed by what I said before the question", () => {
    const { say, sent, outbox } = setUp();
    const before = performance.now();
    wait(1000);
    outbox.act({ kind: "all-in" }, "button");
    say("confirm", { beganAt: before });
    expect(sent).toEqual([]);
  });

  it("goes by itself if its pause would outlast the clock", () => {
    const { say, sent } = setUp(mine(1, clock(1100, 200)));
    say("call"); // 0.7 s of it are over, and 0.6 s are left
    wait(299);
    expect(sent).toEqual([]);
    wait(1);
    expect(sent).toEqual(["call"]);
  });
});

describe("“Raise”", () => {
  it("asks for the amount, and a number is the answer", () => {
    const { voice, say, told, sent } = setUp();
    say("raise");
    expect(voice.view).toMatchObject({ situation: "amount", asksAmount: true });
    expect(told()).toEqual(["And how much?"]);
    say("two fifty");
    expect(voice.view.asksAmount).toBe(false);
    wait(700);
    expect(sent).toEqual(["raise 250"]);
  });

  it("is forgotten on a no, and when my turn is over", () => {
    const { voice, say, show, counts } = setUp();
    say("raise");
    say("no");
    expect(voice.view.situation).toBe("turn");
    say("raise");
    show(theirs(2));
    show(mine(3));
    expect(voice.view.situation).toBe("turn");
    expect(counts()).toEqual([]);
  });

  it("takes no number once the question is gone", () => {
    const { voice, say, sent } = setUp();
    say("raise");
    voice.closeAmount();
    say("two fifty", { within: "amount" });
    wait(1000);
    expect(sent).toEqual([]);
  });

  it("is a bet while nobody has bet", () => {
    const { say, told } = setUp(
      mine(1, { hand: sampleHand({ bet: 0, street: "flop" }) }),
    );
    say("raise");
    expect(told()).toEqual(["And how much?"]);
  });
});

describe("the talk key", () => {
  it("starts a new sentence, and ends it shortly after I let go", () => {
    const { voice, calls } = setUp(theirs());
    voice.key(true);
    voice.key(true); // the keyboard repeats
    expect(calls).toEqual(["restart"]);
    wait(1000);
    voice.key(false);
    wait(299);
    expect(calls).toEqual(["restart"]);
    wait(1);
    expect(calls).toEqual(["restart", "finish"]);
  });

  it("leaves my sentence alone if the table goes on listening", () => {
    const { voice, calls } = setUp(mine());
    voice.key(true);
    voice.key(false);
    wait(1000);
    expect(calls).toEqual(["restart"]);
  });

  it("doesn't cut off a second press", () => {
    const { voice, calls } = setUp(theirs());
    voice.key(true);
    voice.key(false);
    wait(100);
    voice.key(true);
    wait(1000);
    expect(calls).toEqual(["restart", "restart"]);
  });

  it("sits me out and answers questions", () => {
    const { voice, say, calls, counts, told } = setUp(theirs());
    voice.key(true);
    say("deal me out");
    expect(calls).toContain("sit out true");
    say("what's the pot");
    expect(told()).toEqual(["OK, you’re dealt out.", "The pot is 15."]);
    expect(voice.view.note).toBe("The pot is 15.");
    wait(6000);
    expect(voice.view.note).toBeNull();
    expect(counts()).toEqual(["understood", "understood"]);
  });

  it("doesn't make a move out of what I said before my turn", () => {
    const { voice, say, show, sent } = setUp(theirs());
    voice.key(true);
    wait(1000);
    const beganAt = performance.now();
    wait(400);
    show(mine(3));
    say("fold", { within: "key", beganAt });
    wait(1000);
    expect(sent).toEqual([]);
  });

  it("still counts for what I said while I held it", () => {
    const { voice, say, told } = setUp(theirs());
    voice.key(true);
    wait(200);
    const beganAt = performance.now();
    voice.key(false);
    say("what's the pot", { within: "key", beganAt });
    expect(told()).toEqual(["The pot is 15."]);
  });
});

describe("two misses in a row", () => {
  it("make the buttons stand out, with what was heard, until a move goes", () => {
    const { voice, say, outbox, show } = setUp();
    say("fold");
    say("no");
    expect(voice.view.isWeak).toBe(false);
    say("fold");
    say("cancel");
    expect(voice.view).toMatchObject({ isWeak: true, heard: "fold" });
    outbox.act({ kind: "call" }, "button");
    expect(voice.view.isWeak).toBe(false);
    show(theirs(2));
  });

  it("can be a move I corrected", () => {
    const { voice, say } = setUp();
    say("call");
    say("no");
    say("fold");
    say("call");
    expect(voice.view).toMatchObject({ isWeak: true, heard: "fold" });
    wait(700);
    expect(voice.view.isWeak).toBe(false);
  });

  it("aren't two if one was understood in between", () => {
    const { voice, say, show } = setUp();
    say("fold");
    say("no");
    say("call");
    wait(700);
    show(theirs(2));
    show(mine(3));
    say("fold");
    say("no");
    expect(voice.view.isWeak).toBe(false);
  });

  it("can be words nobody understood while I held the key", () => {
    const { voice, say, counts } = setUp(theirs());
    voice.key(true);
    say("[unk] the pot");
    expect(voice.view).toMatchObject({
      isWeak: false,
      note: "Heard “… the pot”. That isn’t a command.",
    });
    say("");
    expect(voice.view).toMatchObject({ isWeak: true, heard: "" });
    expect(voice.view.note).toBe("I didn’t catch that.");
    expect(counts()).toEqual(["missed", "missed"]);
  });

  it("can be a command that wasn't clear enough", () => {
    const { voice, say, counts } = setUp(theirs());
    voice.key(true);
    say("what's the pot", { sure: 0.6 });
    expect(voice.view.note).toBe(
      "I’m not sure you said “what's the pot”. Say it once more.",
    );
    expect(counts()).toEqual(["missed"]);
  });

  it("are never ordinary talk, or a turn that ran out", () => {
    const { voice, say, show, counts } = setUp();
    say("[unk] [unk]");
    say("good call");
    say("[unk]");
    say("call");
    show(theirs(2));
    expect(counts()).toEqual([]);
    expect(voice.view.isWeak).toBe(false);
  });
});

describe("showing my cards", () => {
  it("waits 0.7 seconds, and a “no” stops it", () => {
    const { voice, say, calls, counts } = setUp(over());
    say("show");
    expect(voice.view.isShowing).toBe(true);
    wait(600);
    say("no");
    expect(voice.view.isShowing).toBe(false);
    wait(5000);
    expect(calls).not.toContain("show");
    say("show them");
    wait(700);
    expect(calls).toContain("show");
    expect(voice.view.isShowing).toBe(false);
    expect(counts()).toEqual(["cancelled", "understood"]);
  });

  it("doesn't happen once the next hand has begun", () => {
    const { voice, say, calls, show } = setUp(over());
    say("show");
    show(theirs(1, { hand: sampleHand({ number: 2, actor: 1 }) }));
    expect(voice.view.isShowing).toBe(false);
    wait(5000);
    expect(calls).not.toContain("show");
  });
});

describe("when the clock runs out in the middle of a command", () => {
  it("asks for more time, once", () => {
    const { voice, calls } = setUp(mine(1, clock(3000, 2000)));
    wait(3800);
    voice.speaking(true);
    voice.partial("raise to");
    wait(199);
    expect(calls).toEqual([]);
    wait(1); // a second is left
    expect(calls).toEqual(["need time"]);
    voice.partial("raise to two");
    expect(calls).toEqual(["need time"]);
  });

  it("does so for one that starts in the last second", () => {
    const { voice, calls } = setUp(mine(1, clock(2000)));
    wait(1500);
    voice.speaking(true);
    expect(calls).toEqual([]);
    voice.partial("call");
    expect(calls).toEqual(["need time"]);
  });

  it("doesn't for talk, silence, or a move that is made", () => {
    const { voice, calls, outbox } = setUp(mine(1, clock(2000)));
    voice.speaking(true);
    voice.partial("[unk] raise");
    wait(1500);
    voice.speaking(false);
    voice.partial("call");
    outbox.act({ kind: "call" }, "button");
    voice.speaking(true);
    voice.partial("call");
    wait(1000);
    expect(calls).toEqual([]);
  });

  it("starts again with the next turn, and a longer clock", () => {
    const { voice, calls, show } = setUp(mine(1, clock(500)));
    voice.speaking(true);
    voice.partial("call");
    expect(calls).toEqual(["need time"]);
    show(mine(1, clock(3500)));
    wait(3000);
    expect(calls).toEqual(["need time"]);
    show(mine(3, clock(500)));
    voice.partial("call");
    expect(calls).toEqual(["need time", "need time"]);
  });
});

it("does nothing any more once it is stopped", () => {
  const { voice, say, sent, calls } = setUp(over());
  say("show");
  voice.key(true);
  voice.key(false);
  voice.stop();
  calls.length = 0;
  wait(10_000);
  expect(calls).toEqual([]);
  expect(sent).toEqual([]);
});
