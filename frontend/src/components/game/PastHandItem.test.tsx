import { describe, expect, it } from "vitest";
import type { PastHand } from "../../types/game";
import { sampleMove, sampleState } from "../../utils/poker/sampleTable";
import { AskingBar } from "./AskingBar";
import { PastHandItem } from "./PastHandItem";
import { renderGame } from "./sampleGame";
import { StandingsTable } from "./StandingsTable";

const past: PastHand = {
  number: 12,
  session: "s1",
  stakes: { small: 5, big: 10, ante: 0 },
  button: 0,
  board: ["2c", "9h", "Kh"],
  pots: [
    {
      amount: 240,
      seats: [0, 1],
      wins: [{ seat: 1, amount: 240 }],
      name: "Pair of kings",
    },
  ],
  moves: [
    sampleMove(0, "small", { amount: 5, to: 5 }),
    sampleMove(1, "raise", { amount: 120, to: 120 }),
    sampleMove(0, "call", { amount: 115, to: 120 }),
    sampleMove(0, "fold", { street: "flop" }),
  ],
  started_at: "2027-01-02T20:00:00Z",
  ended_at: "2027-01-02T20:01:00Z",
  players: [
    {
      seat: 0,
      id: "ana",
      name: "Ana",
      cards: ["Ks", "Qd"],
      shown: false,
      before: 1000,
      after: 880,
    },
    {
      seat: 1,
      id: "ben",
      name: "Ben",
      cards: null,
      shown: false,
      before: 1000,
      after: 1120,
    },
  ],
};

describe("a hand that was played", () => {
  it("says who won and what it cost me", () => {
    const { html, text } = renderGame(
      <PastHandItem hand={past} userId="ana" />,
      {},
    );
    expect(text).toContain("Hand 12");
    expect(text).toContain("Ben wins 240 with a pair of kings.");
    expect(text).toContain("−120");
    expect(text).toContain("You call 115.");
    expect(text).toMatch(/Flop.*You fold\./);
    expect(html).toContain('aria-label="king of spades"');
    expect(html).toContain('aria-label="9 of hearts"');
    // Nobody saw what Ben had.
    expect(text).toMatch(/Ben \+120/);
  });
});

describe("how everyone is doing", () => {
  it("counts what they took", () => {
    const player = (name: string, taken: number, chips: number) => ({
      user: name.toLowerCase(),
      name,
      seat: 0,
      taken,
      chips,
      hands: 9,
    });
    const { text } = renderGame(
      <StandingsTable
        standings={{
          id: "s1",
          hands: 9,
          players: [player("Ana", 2000, 800), player("Ben", 1000, 2200)],
        }}
        userId="ana"
      />,
      {},
    );
    expect(text).toMatch(/Ben 2,200 \+1,200.*You 800 −1,200/);
  });
});

describe("who asks for a seat", () => {
  const asking = [
    { id: "mei", name: "Mei", seat: 3 },
    { id: "zoe", name: "Zoe", seat: -1 },
  ];
  it("is asked of the host, one at a time", () => {
    const { text, buttons } = renderGame(<AskingBar />, {
      state: sampleState({ asking }),
    });
    expect(text).toContain("Mei would like seat 4");
    expect(text).toContain("1 more is waiting");
    expect(buttons).toEqual(["Not now", "Let them sit"]);
  });

  it("is nothing for everybody else", () => {
    expect(renderGame(<AskingBar />, { state: sampleState() }).html).toBe("");
  });
});
