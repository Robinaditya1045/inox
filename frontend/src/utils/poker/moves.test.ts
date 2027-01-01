import { describe, expect, it } from "vitest";
import { checkOrCall, myTurn, weigh } from "./moves";
import {
  sampleHand,
  sampleOptions,
  samplePlayer,
  sampleState,
} from "./sampleTable";

const turn = (
  options = sampleOptions(),
  player = samplePlayer("Ana", 0, { stack: 1000 }),
) => ({ hand: 1, turn: 1, options, player });

describe("whose turn it is", () => {
  it("is mine when the table says what I can do", () => {
    expect(myTurn(sampleState())).toMatchObject({
      hand: 1,
      turn: 1,
      options: { call: 10 },
      player: { name: "Ana" },
    });
  });

  it("isn't when it is somebody else's, or nothing is being played", () => {
    const me = { ...sampleState().me, options: null };
    expect(myTurn(null)).toBeNull();
    expect(myTurn(sampleState({ me }))).toBeNull();
    expect(myTurn(sampleState({ hand: null, me }))).toBeNull();
    expect(
      myTurn(
        sampleState({ hand: sampleHand({ actor: -1, stage: "over" }), me }),
      ),
    ).toBeNull();
  });
});

describe("C", () => {
  it("checks when that is free and calls when it isn't", () => {
    expect(checkOrCall(sampleOptions({ check: true, call: 0 }))).toEqual({
      kind: "check",
    });
    expect(checkOrCall(sampleOptions({ call: 40 }))).toEqual({ kind: "call" });
  });
});

describe("what happens to a move", () => {
  it("goes at once from a button, and waits 0.7 seconds from a key", () => {
    for (const action of [
      { kind: "call" },
      { kind: "fold" },
      { kind: "raise", to: 200 },
    ] as const) {
      expect(weigh(action, turn(), "button")).toEqual({ do: "send" });
      expect(weigh(action, turn(), "key")).toEqual({ do: "pause", ms: 700 });
      expect(weigh(action, turn(), "voice")).toEqual({ do: "pause", ms: 700 });
    }
  });

  it("asks before all in, however it is said", () => {
    const short = turn(
      sampleOptions({ call: 300, min: 0, max: 0 }),
      samplePlayer("Ana", 0, { stack: 300 }),
    );
    for (const source of ["button", "key", "voice"] as const) {
      expect(weigh({ kind: "all-in" }, turn(), source)).toEqual({
        do: "ask",
        question: "Go all in with 1,000?",
      });
      expect(weigh({ kind: "raise", to: 1000 }, turn(), source)).toEqual({
        do: "ask",
        question: "Go all in with 1,000?",
      });
      // Calling can take the last chip as well.
      expect(weigh({ kind: "call" }, short, source)).toEqual({
        do: "ask",
        question: "Call with your last 300?",
      });
      expect(weigh({ kind: "all-in" }, short, source)).toEqual({
        do: "ask",
        question: "Call with your last 300?",
      });
    }
  });

  it("asks before folding for nothing, unless a button was pressed", () => {
    const free = turn(sampleOptions({ check: true, call: 0 }));
    expect(weigh({ kind: "fold" }, free, "button")).toEqual({ do: "send" });
    for (const source of ["key", "voice"] as const) {
      expect(weigh({ kind: "fold" }, free, source)).toEqual({
        do: "ask",
        question: "Checking is free. Fold anyway?",
      });
    }
  });

  it("asks before more than half of somebody's chips, unless a button was pressed", () => {
    // 900 left and 100 already bet: raising to 550 costs exactly half.
    const mine = turn(
      sampleOptions({ call: 100, min: 300 }),
      samplePlayer("Ana", 0, { stack: 900, bet: 100 }),
    );
    expect(weigh({ kind: "raise", to: 550 }, mine, "key")).toEqual({
      do: "pause",
      ms: 700,
    });
    expect(weigh({ kind: "raise", to: 551 }, mine, "key")).toEqual({
      do: "ask",
      question: "Raise to 551? That’s more than half your chips.",
    });
    expect(weigh({ kind: "raise", to: 551 }, mine, "button")).toEqual({
      do: "send",
    });
    const big = turn(
      sampleOptions({ call: 501 }),
      samplePlayer("Ana", 0, { stack: 1000 }),
    );
    expect(weigh({ kind: "call" }, big, "voice")).toEqual({
      do: "ask",
      question: "Call 501? That’s more than half your chips.",
    });
  });
});
