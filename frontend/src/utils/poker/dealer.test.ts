import { describe, expect, it } from "vitest";
import { parseCommand } from "../../speech/commands";
import { talkKeyPhrases, questionPhrases } from "../../speech/phrases";
import type { GameAction, GameState } from "../../types/game";
import { dealerSays } from "./dealer";
import { myTurn, weigh } from "./moves";
import {
  sampleHand,
  sampleOptions,
  samplePlayer,
  sampleState,
} from "./sampleTable";
import { meaning } from "./spoken";
import { ASK_AMOUNT } from "./tableVoice";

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

/** What is asked about a move, in all its forms. */
function questions(): string[] {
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
  return asked;
}

/** What it answers to everything that can be said, at all sorts of moments. */
function answers(): string[] {
  const answered: string[] = [];
  const states = [
    mine(),
    mine(1, 0),
    { ...mine(), me: { ...mine().me, options: sampleOptions({ max: 0 }) } },
    theirs(),
    over(),
    sampleState({ hand: null, me: notMine }),
  ];
  const situations = ["turn", "question", "amount", "after", "key"] as const;
  const phrases = new Set([...questionPhrases(), ...talkKeyPhrases()]);
  for (const text of phrases) {
    const words = text
      .split(" ")
      .map((word) => ({ word, confidence: 1, seconds: 0.3 }));
    const said = { text, words, confidence: 1, tooLong: false };
    for (const state of states) {
      for (const situation of situations) {
        const moment = { state, situation, sure: 0.9, takesYes: false };
        const meant = meaning(said, moment);
        if (meant.do === "tell") answered.push(meant.aloud ?? meant.text);
      }
    }
  }
  return answered;
}

const inWords = (line: string) =>
  line
    .toLowerCase()
    .replace(/[?.,“”]/g, "")
    .replace(/’/g, "'")
    .replace(/\b200\b/g, "two hundred")
    .replace(/\b800\b/g, "eight hundred")
    .replace(/\b30\b/g, "thirty")
    .replace(/\b(\d+)\b/g, "forty")
    .split(" ");

// With loudspeakers its voice comes back through the microphone. It goes quiet when it hears
// somebody, so that can be any beginning of what it says.
it("says nothing that begins with a command, or has the answer in it", () => {
  const lines = new Set([
    ...questions(),
    ...answers(),
    ASK_AMOUNT,
    dealerSays(theirs(), mine(3))!,
    dealerSays(theirs(), mine(3, 0))!,
  ]);
  expect(lines.size).toBeGreaterThan(20);
  for (const line of lines) {
    const sentences = line.split(/(?<=[.?]) /);
    for (const part of [line, ...sentences].map(inWords)) {
      const beginnings = part.map((_, i) => part.slice(0, i + 1).join(" "));
      const commands = beginnings.filter((begun) => parseCommand(begun));
      expect([line, commands]).toEqual([line, []]);
    }
    expect(line).not.toMatch(/\b(confirm|cancel|yes)\b/i);
  }
});
