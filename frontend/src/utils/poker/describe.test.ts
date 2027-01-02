import { describe, expect, it } from "vitest";
import type { GameState } from "../../types/game";
import {
  handInWords,
  lastMoves,
  news,
  sayAction,
  sayMove,
  sayResult,
  sayTurn,
  tagMove,
} from "./describe";
import {
  sampleHand,
  sampleMove,
  sampleOptions,
  samplePlayer,
  sampleSeat,
  sampleState,
} from "./sampleTable";

describe("a hand in words", () => {
  it("has an article where people say one", () => {
    const said = [
      ["Pair of kings", "a pair of kings"],
      ["Two pair, kings and eights", "two pair, kings and eights"],
      ["Three kings", "three kings"],
      ["Straight to the ten", "a straight to the ten"],
      ["Flush, ace high", "a flush, ace high"],
      ["Full house, kings over eights", "a full house, kings over eights"],
      ["Four kings", "four kings"],
      ["Royal flush", "a royal flush"],
      ["Ace high", "ace high"],
    ];
    for (const [name, words] of said) expect(handInWords(name)).toBe(words);
  });
});

describe("a move in words", () => {
  it.each([
    [sampleMove(1, "fold"), "Ben folds", "You fold", "Fold"],
    [sampleMove(1, "check"), "Ben checks", "You check", "Check"],
    [
      sampleMove(1, "call", { amount: 40, to: 60 }),
      "Ben calls 40",
      "You call 40",
      "Call 60",
    ],
    [
      sampleMove(1, "bet", { amount: 1200, to: 1200 }),
      "Ben bets 1,200",
      "You bet 1,200",
      "Bet 1,200",
    ],
    [
      sampleMove(1, "raise", { amount: 60, to: 80 }),
      "Ben raises to 80",
      "You raise to 80",
      "Raise to 80",
    ],
    [
      sampleMove(1, "raise", { amount: 60, to: 80, all_in: true }),
      "Ben is all in for 80",
      "You are all in for 80",
      "All in 80",
    ],
    [
      sampleMove(1, "call", { amount: 60, to: 80, all_in: true }),
      "Ben calls all in for 80",
      "You call all in for 80",
      "All in 80",
    ],
    [
      sampleMove(1, "small", { amount: 5, to: 5 }),
      "Ben posts the small blind, 5",
      "You post the small blind, 5",
      "Small blind 5",
    ],
    [
      sampleMove(1, "big", { amount: 10, to: 10 }),
      "Ben posts the big blind, 10",
      "You post the big blind, 10",
      "Big blind 10",
    ],
    [
      sampleMove(1, "post", { amount: 10, to: 10 }),
      "Ben posts 10",
      "You post 10",
      "Posts 10",
    ],
    [sampleMove(1, "ante", { amount: 2 }), "Ben antes 2", "You ante 2", ""],
  ])("%j", (move, theirs, mine, tag) => {
    expect(sayMove(move, "Ben")).toBe(theirs);
    expect(sayMove(move, null)).toBe(mine);
    expect(tagMove(move)).toBe(tag);
  });
});

describe("what a seat last did", () => {
  it("is from this street, and a fold or all in stays", () => {
    const hand = sampleHand({
      street: "flop",
      moves: [
        sampleMove(1, "small", { amount: 5, to: 5 }),
        sampleMove(0, "call", { amount: 10, to: 10 }),
        sampleMove(1, "raise", { amount: 995, to: 1000, all_in: true }),
        sampleMove(2, "fold"),
        sampleMove(0, "call", { amount: 990, to: 1000 }),
        sampleMove(0, "check", { street: "flop" }),
        sampleMove(3, "call", { amount: 10, to: 10 }),
      ],
    });
    expect(lastMoves(hand)).toEqual({
      0: "Check",
      1: "All in 1,000",
      2: "Fold",
    });
  });
});

describe("whose turn it is, in words", () => {
  it("says what I have to do", () => {
    expect(sayTurn(sampleState())).toBe("Your turn. 10 to call.");
    const free = sampleOptions({ check: true, call: 0 });
    expect(
      sayTurn(sampleState({ me: { ...sampleState().me, options: free } })),
    ).toBe("Your turn. You can check.");
  });

  it("names somebody else", () => {
    const state = sampleState({
      hand: sampleHand({ actor: 1 }),
      me: { ...sampleState().me, options: null },
    });
    expect(sayTurn(state)).toBe("Ben’s turn.");
    expect(
      sayTurn({ ...state, hand: sampleHand({ actor: -1, stage: "dealing" }) }),
    ).toBe("");
    expect(sayTurn({ ...state, hand: null })).toBe("");
  });
});

describe("how a hand ended, in words", () => {
  const over = (pots: NonNullable<GameState["hand"]>["pots"]) =>
    sayResult(
      sampleState({ hand: sampleHand({ actor: -1, stage: "over", pots }) }),
    );

  it("names the winner and their hand", () => {
    expect(
      over([
        {
          amount: 240,
          seats: [1, 2],
          wins: [{ seat: 1, amount: 240 }],
          name: "Pair of eights",
        },
      ]),
    ).toBe("Ben wins 240 with a pair of eights.");
    expect(
      over([
        {
          amount: 1500,
          seats: [0],
          wins: [{ seat: 0, amount: 1500 }],
          name: "",
        },
      ]),
    ).toBe("You win 1,500.");
  });

  it("adds up the pots when they all go to the same people", () => {
    const pot = (amount: number, seats: number[], winners: number[]) => ({
      amount,
      seats,
      wins: winners.map((seat) => ({ seat, amount })),
      name: "Flush, king high",
    });
    expect(over([pot(1488, [0, 1, 2], [0]), pot(2229, [0, 1], [0])])).toBe(
      "You win 3,717 with a flush, king high.",
    );
    expect(over([pot(90, [0, 1, 2], [0, 1]), pot(20, [0, 1], [0, 1])])).toBe(
      "You and Ben split 110 with a flush, king high.",
    );
    expect(over([pot(90, [0, 1, 2], [2]), pot(20, [0, 1], [1])])).toContain(
      "Ben wins a side pot of 20",
    );
  });

  it("shares a pot between equal hands", () => {
    expect(
      over([
        {
          amount: 245,
          seats: [0, 1, 2],
          wins: [
            { seat: 0, amount: 125 },
            { seat: 1, amount: 120 },
          ],
          name: "Ace high",
        },
      ]),
    ).toBe("You and Ben split 245 with ace high.");
  });

  it("takes side pots one by one", () => {
    expect(
      over([
        {
          amount: 300,
          seats: [0, 1, 2],
          wins: [{ seat: 2, amount: 300 }],
          name: "Flush, ace high",
        },
        {
          amount: 100,
          seats: [0, 1],
          wins: [{ seat: 1, amount: 100 }],
          name: "Pair of eights",
        },
      ]),
    ).toBe(
      "Cleo wins the main pot of 300 with a flush, ace high. Ben wins a side pot of 100 with a pair of eights.",
    );
  });

  it("says nothing before it is over", () => {
    expect(sayResult(sampleState())).toBe("");
    expect(sayResult(sampleState({ hand: null }))).toBe("");
  });
});

describe("what a screen reader is told", () => {
  const before = sampleState();
  const hand = before.hand!;
  const notMine = { ...before.me, options: null };

  it("is nothing when nothing happened, as after a reconnect", () => {
    expect(news(before, sampleState({ n: 9, mark: "x" }))).toEqual([]);
  });

  it("is where things stand for somebody who just came", () => {
    expect(news(null, before)).toEqual([
      "You have king of spades and king of diamonds.",
      "Your turn. 10 to call.",
    ]);
    expect(
      news(
        null,
        sampleState({
          hand: sampleHand({ actor: 1, cards: {}, names: {} }),
          me: { ...notMine, seat: -1 },
        }),
      ),
    ).toEqual(["Ben’s turn."]);
    expect(news(null, sampleState({ hand: null, me: notMine }))).toEqual([]);
  });

  it("is each move once, then whose turn it is", () => {
    const after = sampleState({
      hand: sampleHand({
        turn: 3,
        actor: 2,
        moves: [
          ...hand.moves,
          sampleMove(0, "raise", { amount: 30, to: 30 }),
          sampleMove(1, "fold"),
        ],
      }),
      me: notMine,
    });
    expect(news(before, after)).toEqual([
      "You raise to 30.",
      "Ben folds.",
      "Cleo’s turn.",
    ]);
    expect(news(after, { ...after, n: 4 })).toEqual([]);
  });

  it("tells the streets in the order they happened", () => {
    const after = sampleState({
      hand: sampleHand({
        turn: 5,
        actor: 1,
        street: "turn",
        board: ["2c", "9h", "Kh", "7d"],
        names: { "0": "Three kings" },
        moves: [
          ...hand.moves,
          sampleMove(0, "call", { amount: 10, to: 10 }),
          sampleMove(1, "check", { street: "flop" }),
          sampleMove(0, "check", { street: "flop" }),
        ],
      }),
      me: notMine,
    });
    expect(news(before, after)).toEqual([
      "You call 10.",
      "Flop: 2 of clubs, 9 of hearts and king of hearts.",
      "Ben checks.",
      "You check.",
      "Turn: 7 of diamonds.",
      "You have three kings.",
      "Ben’s turn.",
    ]);
  });

  it("is my cards when a new hand is dealt, and not the blinds", () => {
    const after = sampleState({
      hand: sampleHand({
        number: 2,
        cards: { "0": ["2c", "7d"] },
        names: { "0": "7 high" },
      }),
    });
    expect(news(before, after)).toEqual([
      "Hand 2. You have 2 of clubs and 7 of diamonds.",
      "Your turn. 10 to call.",
    ]);
  });

  it("is who shows what, and who won", () => {
    const after = sampleState({
      hand: sampleHand({
        actor: -1,
        stage: "over",
        cards: { "0": ["Ks", "Kd"], "1": ["8h", "8s"] },
        pots: [
          {
            amount: 400,
            seats: [0, 1],
            wins: [{ seat: 0, amount: 400 }],
            name: "Pair of kings",
          },
        ],
      }),
      me: notMine,
    });
    expect(news(before, after)).toEqual([
      "Ben shows 8 of hearts and 8 of spades.",
      "You win 400 with a pair of kings.",
    ]);
  });

  it("is who comes and goes", () => {
    const after = sampleState({
      seats: [
        before.seats[0],
        { ...before.seats[1]!, here: false },
        null,
        sampleSeat("Dev"),
        null,
        null,
      ],
    });
    expect(news(before, after)).toEqual([
      "Ben lost the connection.",
      "Cleo left seat 3.",
      "Dev sits in seat 4.",
    ]);
    expect(news(after, before)).toEqual([
      "Ben is back.",
      "Cleo sits in seat 3.",
      "Dev left seat 4.",
    ]);
  });

  it("is a game that stops", () => {
    expect(
      news(before, { ...before, hand: null, cancelled: 1, me: notMine }),
    ).toEqual(["Hand 1 was called off. Everyone has their chips back."]);
    const idle = sampleState({ hand: null, me: notMine });
    expect(news(idle, { ...idle, running: false })).toEqual([
      "The game is paused.",
    ]);
    expect(news(idle, { ...idle, running: false, session: null })).toEqual([
      "The session is over.",
    ]);
    expect(
      news(before, {
        ...before,
        frozen: { left_ms: 60_000, missing: ["Ben"] },
      }),
    ).toEqual(["Waiting for Ben to come back."]);
  });

  it("only ever names cards that are on the table or shown to me", () => {
    const after = sampleState({
      hand: sampleHand({
        number: 2,
        cards: {},
        names: {},
        players: [samplePlayer("Ben", 1), samplePlayer("Cleo", 2)],
        actor: 1,
      }),
      me: { ...notMine, seat: -1 },
    });
    expect(news(before, after)).toEqual(["Hand 2.", "Ben’s turn."]);
  });
});

it("names what I am about to do", () => {
  const options = sampleOptions({ call: 1200 });
  const said = [
    [{ kind: "fold" }, "Fold"],
    [{ kind: "check" }, "Check"],
    [{ kind: "call" }, "Call 1,200"],
    [{ kind: "bet", to: 50 }, "Bet 50"],
    [{ kind: "raise", to: 2400 }, "Raise to 2,400"],
    [{ kind: "all-in" }, "All in"],
  ] as const;
  for (const [action, words] of said) {
    expect(sayAction(action, options)).toBe(words);
  }
});
