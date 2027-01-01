import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameRejected, GameState } from "../../types/game";
import { GameSocket, type GameSocketStatus } from "./gameSocket";

/** A connection whose other end is the test. */
class FakeSocket {
  static all: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  sent: { type: string; payload?: unknown }[] = [];
  closed = false;
  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
  says(type: string, payload?: unknown) {
    this.onmessage?.({ data: JSON.stringify({ type, payload }) });
  }
  shows(n: number, mark = `m${n}`) {
    this.says("GAME_STATE", { n, mark });
  }
  drops(code = 1006) {
    this.onclose?.({ code });
  }
}

const newest = () => FakeSocket.all[FakeSocket.all.length - 1];

function setUp() {
  const seen = {
    states: [] as number[],
    rejected: [] as GameRejected[],
    statuses: [] as GameSocketStatus[],
    closed: [] as string[],
  };
  const socket = new GameSocket({
    url: (mark) => `ws://games/t1?seen=${mark}`,
    onState: (s: GameState) => seen.states.push(s.n),
    onRejected: (r) => seen.rejected.push(r),
    onStatus: (s) => seen.statuses.push(s),
    onClosed: (why) => seen.closed.push(why),
    open: (url) => new FakeSocket(url) as unknown as WebSocket,
  });
  socket.start();
  return { socket, seen };
}

describe("the game socket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    FakeSocket.all = [];
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("hands on what the table says", () => {
    const { seen } = setUp();
    newest().onopen?.();
    newest().shows(1);
    newest().says("GAME_REJECTED", { for: "GAME_SIT", code: "seat" });
    newest().says("SOMETHING_NEW", {});
    newest().onmessage?.({ data: "not json" });
    expect(seen.states).toEqual([1]);
    expect(seen.rejected).toEqual([{ for: "GAME_SIT", code: "seat" }]);
    expect(seen.statuses).toEqual(["connecting", "open"]);
  });

  it("drops a table older than the one it has shown", () => {
    const { seen } = setUp();
    newest().onopen?.();
    newest().shows(2);
    newest().shows(1);
    newest().shows(2);
    newest().shows(3);
    expect(seen.states).toEqual([2, 3]);
    // The next connection counts from the beginning.
    newest().drops();
    vi.advanceTimersByTime(500);
    newest().onopen?.();
    newest().shows(1);
    expect(seen.states).toEqual([2, 3, 1]);
  });

  it("tries again after 0.5, 1, 2, 4 and then every 5 seconds, for ever", () => {
    const { seen } = setUp();
    for (const wait of [500, 1000, 2000, 4000, 5000, 5000, 5000]) {
      const tries = FakeSocket.all.length;
      newest().drops();
      vi.advanceTimersByTime(wait - 1);
      expect(FakeSocket.all).toHaveLength(tries);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.all).toHaveLength(tries + 1);
    }
    expect(seen.statuses).toEqual(["connecting", "lost"]);
    // Once it has had a table again, the next loss starts from half a second.
    newest().onopen?.();
    newest().shows(1);
    const tries = FakeSocket.all.length;
    newest().drops();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(tries + 1);
  });

  it("keeps waiting longer for a server that opens and drops at once", () => {
    setUp();
    newest().onopen?.();
    newest().drops();
    vi.advanceTimersByTime(500);
    newest().onopen?.();
    newest().drops();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(2);
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(3);
  });

  it("doesn't have everyone come back in the same moment", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.999);
    setUp();
    newest().drops();
    vi.advanceTimersByTime(351);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("says what it last saw when it comes back", () => {
    setUp();
    expect(newest().url).toBe("ws://games/t1?seen=");
    newest().onopen?.();
    newest().shows(1, "a");
    newest().shows(2, "b");
    newest().drops();
    vi.advanceTimersByTime(500);
    expect(newest().url).toBe("ws://games/t1?seen=b");
  });

  it("answers every beat", () => {
    setUp();
    newest().onopen?.();
    newest().says("GAME_BEAT");
    newest().says("GAME_BEAT");
    expect(newest().sent).toEqual([
      { type: "GAME_BEAT" },
      { type: "GAME_BEAT" },
    ]);
  });

  it("gives up on a connection that says nothing for 11 seconds", () => {
    const { seen } = setUp();
    const first = newest();
    first.onopen?.();
    vi.advanceTimersByTime(10_000);
    first.says("GAME_BEAT");
    vi.advanceTimersByTime(10_999);
    expect(first.closed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(first.closed).toBe(true);
    expect(seen.statuses).toEqual(["connecting", "open", "lost"]);
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(2);
    // Whatever the old one still has to say comes too late.
    first.shows(9);
    first.drops();
    expect(seen.states).toEqual([]);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("gives up on one that never opens", () => {
    setUp();
    vi.advanceTimersByTime(11_000);
    expect(newest().closed).toBe(true);
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("tries at once when nudged, and not while all is well", () => {
    const { socket } = setUp();
    for (let i = 0; i < 6; i++) {
      newest().drops();
      vi.advanceTimersByTime(5000);
    }
    newest().drops();
    const tries = FakeSocket.all.length;
    socket.nudge();
    expect(FakeSocket.all).toHaveLength(tries + 1);
    newest().onopen?.();
    newest().shows(1);
    socket.nudge();
    vi.advanceTimersByTime(4000);
    expect(FakeSocket.all).toHaveLength(tries + 1);
  });

  it("finds out at once about a connection that died while the computer slept", () => {
    const { socket } = setUp();
    newest().onopen?.();
    // Timers stand still in a sleeping computer; the clock on the wall doesn't.
    vi.setSystemTime(Date.now() + 60_000);
    socket.nudge();
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("stops when they are no longer a member, or the table is gone", () => {
    for (const [code, why] of [
      [4001, "removed"],
      [4004, "gone"],
    ] as const) {
      const { socket, seen } = setUp();
      const tries = FakeSocket.all.length;
      newest().onopen?.();
      newest().drops(code);
      socket.nudge();
      vi.advanceTimersByTime(60_000);
      expect(seen.closed).toEqual([why]);
      expect(FakeSocket.all).toHaveLength(tries);
    }
  });

  it("stops when told to", () => {
    const { socket, seen } = setUp();
    newest().onopen?.();
    socket.stop();
    expect(newest().closed).toBe(true);
    newest().shows(1);
    newest().drops();
    socket.nudge();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(seen.states).toEqual([]);
  });

  it("says whether something could be sent", () => {
    const { socket } = setUp();
    expect(socket.send("GAME_STAND")).toBe(false);
    newest().onopen?.();
    expect(socket.send("GAME_SIT", { seat: 2, post: false })).toBe(true);
    expect(newest().sent).toEqual([
      { type: "GAME_SIT", payload: { seat: 2, post: false } },
    ]);
    newest().drops();
    expect(socket.send("GAME_STAND")).toBe(false);
  });
});
