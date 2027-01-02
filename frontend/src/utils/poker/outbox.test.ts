import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameRejected, GameState } from "../../types/game";
import { Outbox } from "./outbox";
import { sampleHand, sampleState } from "./sampleTable";

function setUp() {
  const sent: unknown[] = [];
  let connected = true;
  const outbox = new Outbox({
    send: (payload) => {
      if (connected) sent.push(payload);
      return connected;
    },
    onChange: () => {},
  });
  outbox.shown(sampleState());
  return {
    sent,
    outbox,
    connect: (yes: boolean) => void (connected = yes),
  };
}

const later = (turn: number, rest: Partial<GameState> = {}) =>
  sampleState({
    hand: sampleHand({ turn, actor: 1 }),
    me: { ...sampleState().me, options: null },
    ...rest,
  });
const refusal = (turn: number): GameRejected => ({
  for: "GAME_ACTION",
  hand: 1,
  turn,
  code: "min",
  message: "The minimum raise is to 20",
});
const call = { hand: 1, turn: 1, action: "call" };

describe("sending a move", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("from a button sends it at once, named by hand and turn", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "raise", to: 200 }, "button");
    expect(sent).toEqual([{ hand: 1, turn: 1, action: "raise", to: 200 }]);
    expect(outbox.pending).toMatchObject({ mode: "sent" });
    outbox.shown(later(2));
    expect(outbox.pending).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(sent).toHaveLength(1);
  });

  it("counts two clicks as one move", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "call" }, "button");
    outbox.act({ kind: "call" }, "button");
    outbox.act({ kind: "fold" }, "button");
    expect(sent).toEqual([call]);
  });

  it("does nothing when it isn't my turn", () => {
    const { outbox, sent } = setUp();
    outbox.shown(later(2));
    outbox.act({ kind: "call" }, "button");
    outbox.act({ kind: "call" }, "key");
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([]);
    expect(outbox.pending).toBeNull();
  });

  it("is repeated every 2 seconds until the table has it", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "call" }, "button");
    // Somebody else's chat or seat changes nothing about my turn.
    outbox.shown(sampleState({ n: 2 }));
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(2000);
    vi.advanceTimersByTime(2000);
    expect(sent).toEqual([call, call, call]);
    outbox.shown(later(2));
    vi.advanceTimersByTime(10_000);
    expect(sent).toHaveLength(3);
  });

  it("goes out as soon as the connection is back", () => {
    const { outbox, sent, connect } = setUp();
    connect(false);
    outbox.act({ kind: "call" }, "button");
    expect(outbox.pending).toMatchObject({ mode: "sent" });
    vi.advanceTimersByTime(1500);
    connect(true);
    outbox.reconnected();
    outbox.shown(sampleState());
    expect(sent).toEqual([call]);
  });

  it("is dropped if the turn has passed meanwhile", () => {
    for (const now of [
      later(2),
      later(1, { hand: null }),
      later(1, { hand: sampleHand({ number: 2 }) }),
    ]) {
      const { outbox, sent, connect } = setUp();
      connect(false);
      outbox.act({ kind: "call" }, "button");
      connect(true);
      outbox.reconnected();
      outbox.shown(now);
      vi.advanceTimersByTime(10_000);
      expect(sent).toEqual([]);
      expect(outbox.pending).toBeNull();
    }
  });

  it("waits while the table waits for people after a restart", () => {
    const { outbox, sent, connect } = setUp();
    connect(false);
    outbox.act({ kind: "call" }, "button");
    connect(true);
    outbox.reconnected();
    outbox.shown(
      sampleState({ frozen: { left_ms: 60_000, missing: ["Ben"] } }),
    );
    vi.advanceTimersByTime(6000);
    expect(sent).toEqual([]);
    outbox.shown(sampleState());
    expect(sent).toEqual([call]);
  });
});

describe("a move the server refuses", () => {
  it("can be made again, and the reason is shown", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "raise", to: 12 }, "button");
    expect(outbox.refused(refusal(1))).toBe(true);
    expect(outbox.pending).toBeNull();
    outbox.act({ kind: "call" }, "button");
    expect(sent).toHaveLength(2);
    outbox.stop();
  });

  it("says nothing about a turn that has passed", () => {
    const { outbox } = setUp();
    outbox.shown(later(5));
    expect(outbox.refused(refusal(1))).toBe(false);
  });
});

describe("a move from a key", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("can be cancelled for 0.7 seconds", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "call" }, "key");
    expect(outbox.pending).toMatchObject({ mode: "pause", ms: 700 });
    vi.advanceTimersByTime(699);
    expect(sent).toEqual([]);
    outbox.cancel();
    expect(outbox.pending).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(sent).toEqual([]);

    outbox.act({ kind: "call" }, "key");
    vi.advanceTimersByTime(700);
    expect(sent).toEqual([call]);
  });

  it("is replaced by another one, and sent early by a yes", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "fold" }, "key");
    vi.advanceTimersByTime(400);
    outbox.act({ kind: "call" }, "key");
    vi.advanceTimersByTime(400);
    expect(sent).toEqual([]);
    outbox.confirm();
    expect(sent).toEqual([call]);
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(1);
  });

  it("isn't sent when the turn passes during the pause", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "call" }, "key");
    outbox.shown(later(2));
    expect(outbox.pending).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(sent).toEqual([]);
  });
});

describe("a move that needs a yes", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("waits for it as long as the turn lasts", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "all-in" }, "button");
    expect(outbox.pending).toMatchObject({
      mode: "ask",
      question: "Go all in with 1,000?",
    });
    vi.advanceTimersByTime(20_000);
    expect(sent).toEqual([]);
    outbox.confirm();
    expect(sent).toEqual([{ hand: 1, turn: 1, action: "all-in" }]);
  });

  it("is forgotten on a no, and when the turn has passed", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "all-in" }, "button");
    outbox.cancel();
    outbox.confirm();
    outbox.act({ kind: "all-in" }, "button");
    outbox.shown(later(2));
    outbox.confirm();
    expect(sent).toEqual([]);
  });

  it("can't be taken back once it is sent", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "call" }, "button");
    outbox.cancel();
    expect(outbox.pending).toMatchObject({ mode: "sent" });
    expect(sent).toHaveLength(1);
  });

  it("stays while the turn does", () => {
    const { outbox } = setUp();
    outbox.act({ kind: "all-in" }, "button");
    outbox.shown(sampleState({ n: 2, watching: 3 }));
    expect(outbox.pending).toMatchObject({ mode: "ask" });
  });
});

describe("a move I said", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("remembers that, and whether the table only checks what it heard", () => {
    const { outbox } = setUp();
    outbox.act({ kind: "call" }, "voice");
    expect(outbox.pending).toMatchObject({ mode: "pause", source: "voice" });
    expect(outbox.pending).not.toHaveProperty("isCheck");
    outbox.act({ kind: "call" }, "voice", { isUnclear: true });
    expect(outbox.pending).toMatchObject({
      mode: "ask",
      question: "Did you say call 10?",
      isCheck: true,
    });
    outbox.act({ kind: "call" }, "voice", { style: "ask" });
    expect(outbox.pending).toMatchObject({ aloud: "Do you want to call 10?" });
    outbox.confirm();
    expect(outbox.pending).toMatchObject({ mode: "sent", source: "voice" });
    outbox.stop();
  });

  it("waits while I say something more, and then for the rest of its pause", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "call" }, "voice");
    vi.advanceTimersByTime(600);
    outbox.hold();
    vi.advanceTimersByTime(300);
    outbox.hold(); // as often as you like
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([]);
    outbox.release();
    vi.advanceTimersByTime(99);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([call]);
    outbox.stop();
  });

  it("waits no longer than 2 seconds for talk in the room", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "call" }, "voice");
    vi.advanceTimersByTime(600);
    outbox.hold();
    vi.advanceTimersByTime(2000);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([call]);
    outbox.release();
    expect(sent).toHaveLength(1);
    outbox.stop();
  });

  it("holds nothing but a move that is about to go", () => {
    const { outbox, sent } = setUp();
    outbox.hold();
    outbox.release();
    outbox.act({ kind: "all-in" }, "voice");
    outbox.hold();
    outbox.release();
    vi.advanceTimersByTime(5000);
    expect(sent).toEqual([]);
    outbox.cancel();
    outbox.act({ kind: "call" }, "voice");
    outbox.hold();
    outbox.cancel();
    outbox.release();
    vi.advanceTimersByTime(5000);
    expect(sent).toEqual([]);
  });

  it("is replaced by the next one, which waits its own full pause", () => {
    const { outbox, sent } = setUp();
    outbox.act({ kind: "fold" }, "voice");
    vi.advanceTimersByTime(500);
    outbox.hold();
    outbox.act({ kind: "call" }, "voice");
    outbox.release();
    vi.advanceTimersByTime(699);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([call]);
    outbox.stop();
  });
});
