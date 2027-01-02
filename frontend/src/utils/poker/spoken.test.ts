import { describe, expect, it } from "vitest";
import type { GameState, MoveOptions } from "../../types/game";
import {
  sampleHand,
  sampleOptions,
  samplePlayer,
  sampleSeat,
  sampleState,
} from "./sampleTable";
import {
  heardText,
  isUnfinishedCommand,
  meaning,
  type Meant,
  type Moment,
} from "./spoken";

/** What the listener heard: "raise to:0.2 fifty" gives a word its length in seconds. */
const heard = (said: string, confidence = 1) => {
  const words = said
    .split(" ")
    .filter(Boolean)
    .map((part) => {
      const [word, seconds = "0.3"] = part.split(":");
      return { word, confidence, seconds: Number(seconds) };
    });
  return {
    text: words.map(({ word }) => word).join(" "),
    words,
    confidence,
    tooLong: false,
  };
};

const mine = (options: Partial<MoveOptions> = {}, rest = {}): GameState =>
  sampleState({
    me: { ...sampleState().me, options: sampleOptions(options) },
    ...rest,
  });
const free = mine(
  { check: true, call: 0, min: 10, half: 20, pot: 40, triple: 0 },
  {
    hand: sampleHand({
      bet: 0,
      street: "flop",
      pots: [{ amount: 40, seats: [0, 1], wins: [], name: "" }],
    }),
  },
);
const theirs = sampleState({
  hand: sampleHand({ actor: 1, bet: 40 }),
  me: { ...sampleState().me, options: null },
});

const means = (
  said: string,
  moment: Partial<Moment> = {},
  confidence = 1,
): Meant =>
  meaning(heard(said, confidence), {
    state: mine(),
    situation: "turn",
    sure: 0.95,
    takesYes: false,
    ...moment,
  });
const move = (kind: string, to?: number, unclear = false) => ({
  do: "move",
  action: to === undefined ? { kind } : { kind, to },
  unclear,
});
const tell = (text: string) => ({ do: "tell", text });
const nothing = { do: "nothing" };

describe("a move on my turn", () => {
  it.each([
    ["fold", move("fold")],
    ["i'm out", move("fold")],
    ["call it", move("call")],
    ["all in", move("all-in")],
    ["raise two hundred and fifty", move("raise", 250)],
    ["bet three hundred", move("raise", 300)],
    ["make it ninety five", move("raise", 95)],
    ["raise by one hundred", move("raise", 110)],
    ["min raise", move("raise", 20)],
    ["half pot", move("raise", 25)],
    ["raise pot", move("raise", 35)],
    ["three x", move("raise", 30)],
    ["raise", { do: "amount" }],
  ])("“%s”", (said, meant) => expect(means(said)).toEqual(meant));

  it("is a bet while nobody has bet", () => {
    expect(means("raise to one hundred", { state: free })).toEqual(
      move("bet", 100),
    );
    expect(means("raise by one hundred", { state: free })).toEqual(
      move("bet", 100),
    );
    expect(means("check", { state: free })).toEqual(move("check"));
  });

  it("is all in above my chips, and at exactly all of them", () => {
    expect(means("raise to two thousand")).toEqual(move("all-in"));
    expect(means("raise to one thousand")).toEqual(move("all-in"));
  });

  it("has to be the whole sentence", () => {
    expect(means("call [unk]")).toEqual(nothing);
    expect(means("good call")).toEqual(nothing);
    expect(means("")).toEqual(nothing);
    expect(meaning({ ...heard("fold"), tooLong: true }, moment())).toEqual(
      nothing,
    );
  });
});

const moment = (rest: Partial<Moment> = {}): Moment => ({
  state: mine(),
  situation: "turn",
  sure: 0.95,
  takesYes: false,
  ...rest,
});

describe("a move that isn't allowed is explained, not guessed at", () => {
  it.each([
    ["check", mine(), "There’s 10 to call."],
    ["call", free, "There’s nothing to call. You can check."],
    ["raise to five", mine(), "The minimum raise is to 20."],
    ["bet five", free, "The minimum bet is 10."],
    ["three x", free, "There’s no bet to triple yet."],
    [
      "raise to one hundred",
      mine({ min: 0, max: 0 }),
      "You can’t raise now, only call or fold.",
    ],
    [
      "all in",
      mine({ min: 0, max: 0 }),
      "You can’t raise now, only call or fold.",
    ],
  ])("“%s”", (said, state, text) =>
    expect(means(said, { state })).toEqual(tell(text)),
  );

  it("still lets me call with my last chips by saying all in", () => {
    const short = mine(
      { call: 300, min: 0, max: 0 },
      {
        hand: sampleHand({
          bet: 500,
          players: [
            samplePlayer("Ana", 0, { stack: 300 }),
            samplePlayer("Ben", 1),
          ],
        }),
      },
    );
    expect(means("all in", { state: short })).toEqual(move("all-in"));
  });

  it("but not when it isn't sure what was said", () => {
    expect(means("check", {}, 0.6)).toEqual(nothing);
  });
});

describe("what isn't clear is asked about", () => {
  it("below the sureness this player needs", () => {
    expect(means("fold", {}, 0.94)).toEqual(move("fold", undefined, true));
    expect(means("fold", { sure: 0.9 }, 0.94)).toEqual(move("fold"));
  });

  it("when “to fifty” may have been “two fifty”", () => {
    // The word was long
    expect(means("raise to:0.2 fifty")).toEqual(move("raise", 50, true));
    // It was short, and 250 would be far more than the pot
    expect(means("raise to:0.1 sixty")).toEqual(move("raise", 60));
    // It was short, but 250 would be an ordinary raise
    const big = mine({ pot: 400 });
    expect(means("raise to:0.1 sixty", { state: big })).toEqual(
      move("raise", 60, true),
    );
  });

  it("with the other amount, if only that one is allowed", () => {
    const high = mine({ min: 120 });
    expect(means("raise to:0.1 fifty", { state: high })).toEqual(
      move("raise", 250, true),
    );
    const low = mine({ max: 150 });
    expect(means("bet two:0.1 hundred", { state: low })).toEqual(
      move("raise", 100, true),
    );
  });

  it("but only for amounts people bet: whole small blinds", () => {
    expect(means("bet fifty", { state: free })).toEqual(move("bet", 50, true)); // or 15
    expect(means("bet forty", { state: free })).toEqual(move("bet", 40)); // not 14
  });

  it("but not raising without an amount, which is a question already", () => {
    expect(means("raise", {}, 0.6)).toEqual(nothing);
  });
});

describe("after “Raise to how much?”", () => {
  const asked = { situation: "amount" } as const;
  it.each([
    ["two fifty", move("raise", 250)],
    ["five thousand", move("all-in")],
    ["ten", tell("The minimum raise is to 20.")],
    ["[unk] two fifty", move("raise", 250, true)],
    ["half pot", move("raise", 25)],
    ["call", move("call")],
    ["no", { do: "no" }],
    ["two hundred [unk]", nothing],
  ])("“%s”", (said, meant) => expect(means(said, asked)).toEqual(meant));

  it("and a number means nothing at any other time", () => {
    expect(means("two fifty")).toEqual(nothing);
  });
});

describe("an answer to the table", () => {
  const asked = { situation: "question" } as const;
  it("needs “confirm”, and that has to be clear", () => {
    expect(means("confirm", asked)).toEqual({ do: "yes" });
    expect(means("confirm", asked, 0.9)).toEqual(nothing);
    expect(means("confirm")).toEqual(nothing);
  });

  it("can be a plain “yes” to “Did you say call?”", () => {
    expect(means("yes", { ...asked, takesYes: true })).toEqual({ do: "yes" });
  });

  it("says so when “yes” isn't enough", () => {
    const tip = {
      do: "tell",
      text: "Say “confirm” to do it.",
      // Aloud, the word could come back and be the answer.
      aloud: "Are you sure? Then say the word on your screen.",
    };
    expect(means("yes", asked)).toEqual(tip);
    expect(means("yes", asked, 0.9)).toEqual(nothing);
    expect(means("yes")).toEqual(nothing);
  });

  it("can be another move", () => {
    expect(means("fold", asked)).toEqual(move("fold"));
  });

  it.each(["cancel", "wait", "no"])("is no for “%s”, even half heard", (said) =>
    expect(means(said, asked, 0.6)).toEqual({ do: "no" }),
  );
});

describe("after a hand", () => {
  const over = sampleState({
    hand: sampleHand({ stage: "over", actor: -1 }),
    me: { ...sampleState().me, options: null, can_show: true },
  });
  const after = { state: over, situation: "after" } as const;

  it("shows or hides my cards", () => {
    expect(means("show them", after)).toEqual({ do: "show" });
    expect(means("muck", after)).toEqual({ do: "muck" });
    expect(means("so", after)).toEqual(nothing);
    expect(means("show", after, 0.7)).toEqual(nothing);
  });

  it("has nothing to show when I can't", () => {
    expect(means("show", { state: theirs, situation: "key" })).toEqual(
      tell("There’s nothing to show now."),
    );
  });
});

describe("with the talk key", () => {
  const held = (state: GameState): Partial<Moment> => ({
    state,
    situation: "key",
  });
  const out = sampleState({
    ...theirs,
    seats: [sampleSeat("Ana", { out: true }), ...theirs.seats.slice(1)],
  });

  it("skips hands and comes back", () => {
    expect(means("deal me out", held(theirs))).toEqual({
      do: "sit",
      out: true,
    });
    expect(means("i'm back", held(out))).toEqual({ do: "sit", out: false });
    expect(means("i'm back", held(theirs))).toEqual(tell("You’re in already."));
    expect(means("sit out", held(out))).toEqual(
      tell("You’re sitting out already."),
    );
  });

  it("answers questions about the table", () => {
    expect(means("what's the pot", held(mine()))).toEqual(
      tell("The pot is 15."),
    );
    expect(means("how much to call", held(mine()))).toEqual(
      tell("It’s 10 to call."),
    );
    expect(means("how much to call", held(free))).toEqual(
      tell("There’s nothing to call. You can check."),
    );
    // 40 is bet, and nothing of mine is in yet
    expect(means("how much to call", held(theirs))).toEqual(
      tell("It’s 40 to call so far."),
    );
    const matched = sampleState({
      ...theirs,
      hand: sampleHand({
        actor: 1,
        bet: 40,
        players: [samplePlayer("Ana", 0, { bet: 40 })],
      }),
    });
    expect(means("how much to call", held(matched))).toEqual(
      tell("There’s nothing to call so far."),
    );
    const between = sampleState({
      hand: null,
      me: { ...sampleState().me, options: null },
    });
    for (const said of ["what's the pot", "how much to call"]) {
      expect(means(said, held(between))).toEqual(
        tell("There’s no hand right now."),
      );
    }
    const folded = sampleState({
      ...theirs,
      hand: sampleHand({
        actor: 1,
        players: [samplePlayer("Ana", 0, { folded: true })],
      }),
    });
    expect(means("how much to call", held(folded))).toEqual(
      tell("You’re not in this hand."),
    );
  });

  it("plays on my turn, and says so when it isn't", () => {
    expect(means("call", held(mine()))).toEqual(move("call"));
    expect(means("call", held(theirs))).toEqual(tell("It isn’t your turn."));
  });
});

it("does nothing at all while people just talk", () => {
  for (const said of ["fold", "call", "show", "sit out", "what's the pot"]) {
    expect(means(said, { situation: "talk" })).toEqual(nothing);
  }
});

it("knows a command that is still being said", () => {
  for (const so of ["raise", "raise to two", "two fifty", "call", "i'm"]) {
    expect(isUnfinishedCommand(so)).toBe(true);
  }
  for (const so of ["", "[unk]", "call [unk]", "so", "good call"]) {
    expect(isUnfinishedCommand(so)).toBe(false);
  }
});

it("writes down what was heard, with dots for words it doesn't know", () => {
  expect(heardText("raise to fifty")).toBe("raise to fifty");
  expect(heardText("[unk] [unk] raise [unk]")).toBe("… raise …");
  expect(heardText("")).toBe("");
});
