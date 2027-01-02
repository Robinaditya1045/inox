import { describe, expect, it } from "vitest";
import { parseCommand } from "../../speech/commands";
import type { GameAction, GameState } from "../../types/game";
import { dealerSays } from "./dealer";
import { myTurn, weigh } from "./moves";
import {
  sampleHand,
  sampleOptions,
  samplePlayer,
  sampleState,
} from "./sampleTable";

const notMine = { ...sampleState().me, options: null };
const mine = (turn = 1, call = 40): GameState =>
  sampleState({
    hand: sampleHand({ turn }),
    me: {
      ...sampleState().me,
      options: sampleOptions({ call, check: call === 0 }),
    },
  });
const theirs = (turn = 2) =>
  sampleState({ hand: sampleHand({ turn, actor: 1 }), me: notMine });
const over = (rest: Partial<GameState["me"]> = {}) =>
  sampleState({
    hand: sampleHand({
      stage: "over",
      actor: -1,
      pots: [
        {
          amount: 360,
          seats: [0, 1],
          wins: [{ seat: 1, amount: 360 }],
          name: "Pair of nines",
        },
      ],
    }),
    me: { ...notMine, can_show: true, ...rest },
  });

describe("the dealer", () => {
  it("tells me when it is my turn, and what it costs, once", () => {
    expect(dealerSays(theirs(), mine(3))).toBe("Your turn. 40 to call.");
    expect(dealerSays(theirs(), mine(3, 0))).toBe("Your turn. You can check.");
    expect(dealerSays(mine(3), { ...mine(3), watching: 2 })).toBeNull();
    // On coming back to the page too
    expect(dealerSays(null, mine(3))).toBe("Your turn. 40 to call.");
  });

  it("says who won, once, and not what happened before I came", () => {
    const won = "Ben wins 360 with a pair of nines.";
    expect(dealerSays(theirs(), over())).toBe(won);
    expect(dealerSays(over(), over())).toBeNull();
    expect(dealerSays(null, over())).toBeNull();
  });

  it("is quiet once I have moved", () => {
    expect(dealerSays(mine(1), theirs(2))).toBe("");
    expect(dealerSays(theirs(2), theirs(3))).toBeNull();
    expect(dealerSays(null, theirs(2))).toBeNull();
  });

  it("doesn't talk to people who only watch", () => {
    const watching = { seat: -1, options: null, can_show: false };
    expect(dealerSays(null, over(watching))).toBeNull();
    expect(dealerSays(theirs(), over(watching))).toBeNull();
  });

  it("never says my cards", () => {
    const said = [
      dealerSays(theirs(), mine(3)),
      dealerSays(theirs(), over()),
    ].join(" ");
    expect(said).not.toMatch(/king/i);
  });
});

// Its voice can come back through the microphone.
it("asks nothing that would be a command, or the answer to its own question", () => {
  const asked: string[] = [];
  const actions: GameAction[] = [
    { kind: "fold" },
    { kind: "check" },
    { kind: "call" },
    { kind: "all-in" },
    { kind: "raise", to: 200 },
    { kind: "raise", to: 800 },
  ];
  for (const check of [true, false]) {
    for (const stack of [1000, 30]) {
      const player = samplePlayer("Ana", 0, { stack });
      const options = sampleOptions({ check, call: check ? 0 : 30 });
      const turn = { ...myTurn(mine())!, options, player };
      for (const action of actions) {
        for (const isUnclear of [true, false]) {
          for (const style of ["ask", "pause"] as const) {
            const how = weigh(action, turn, "voice", { style, isUnclear });
            if (how.do === "ask") asked.push(how.aloud ?? how.question);
          }
        }
      }
    }
  }
  expect(new Set(asked).size).toBeGreaterThan(8);
  for (const question of asked) {
    for (const part of [question, ...question.split(/(?<=[.?]) /)]) {
      const words = part
        .toLowerCase()
        .replace(/[?.,’]/g, "")
        .replace("200", "two hundred")
        .replace("800", "eight hundred")
        .replace("30", "thirty");
      expect([words, parseCommand(words)]).toEqual([words, null]);
      expect(words).not.toMatch(/\b(confirm|cancel|yes|no|wait)\b/);
    }
  }
});
