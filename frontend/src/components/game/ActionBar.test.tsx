import { describe, expect, it } from "vitest";
import type { GameContextValue } from "../../contexts/game.context";
import type { GameState } from "../../types/game";
import {
  sampleHand,
  sampleOptions,
  samplePlayer,
  sampleSeat,
  sampleState,
} from "../../utils/poker/sampleTable";
import { ActionBar } from "./ActionBar";
import { renderGame, type SampleVoice } from "./sampleGame";

const base = sampleState();
const bar = (
  rest: Partial<Omit<GameState, "me">> & { me?: Partial<GameState["me"]> },
  game: Partial<GameContextValue> = {},
  voice: SampleVoice = {},
) =>
  renderGame(
    <ActionBar />,
    {
      state: sampleState({ ...rest, me: { ...base.me, ...rest.me } }),
      ...game,
    },
    voice,
  );
const idle = { options: null };
const others = sampleHand({ actor: 1 });
const watching = { seat: -1, options: null, host: false } as const;
const full = ["Ben", "Cleo", "Dev", "Eve", "Fay", "Gus"].map((n) =>
  sampleSeat(n),
);

describe("on my turn", () => {
  it("offers what I may do, and what it costs", () => {
    const { text, buttons } = bar({});
    expect(text).toContain("Your turn");
    expect(text).toContain("30 seconds left");
    expect(text).not.toContain("Pot");
    expect(buttons).toEqual(["Fold", "Call 10", "Raise"]);
  });

  it("checks for nothing", () => {
    const options = sampleOptions({ check: true, call: 0 });
    const hand = sampleHand({ street: "flop", bet: 0 });
    expect(bar({ hand, me: { options } }).buttons).toEqual([
      "Fold",
      "Check",
      "Bet",
    ]);
  });

  it("has no raise when that isn't allowed, and only all in when chips are short", () => {
    const closed = sampleOptions({ call: 300, min: 0, max: 0 });
    expect(bar({ me: { options: closed } }).buttons).toEqual([
      "Fold",
      "Call 300",
    ]);
    const short = sampleOptions({ call: 40, min: 60, max: 60 });
    expect(bar({ me: { options: short } }).buttons).toEqual([
      "Fold",
      "Call 40",
      "All in 60",
    ]);
  });

  it("says when a call takes the last chip", () => {
    const hand = sampleHand({
      players: [samplePlayer("Ana", 0, { stack: 300 })],
    });
    const options = sampleOptions({ call: 300, min: 0, max: 0 });
    expect(bar({ hand, me: { options } }).buttons).toEqual([
      "Fold",
      "Call all in 300",
    ]);
  });

  it("asks, waits or sends", () => {
    const move = {
      action: { kind: "call" },
      hand: 1,
      turn: 1,
      source: "key",
    } as const;
    const asks = bar(
      {},
      { pending: { ...move, mode: "ask", question: "Go all in with 1,000?" } },
    );
    expect(asks.text).toContain("Go all in with 1,000?");
    expect(asks.buttons).toEqual(["No, go back", "Yes"]);

    const waits = bar({}, { pending: { ...move, mode: "pause", ms: 700 } });
    expect(waits.text).toContain("Call 10");
    expect(waits.buttons).toEqual(["Cancel", "Now"]);

    const sent = bar({}, { pending: { ...move, mode: "sent" } });
    expect(sent.buttons).toEqual([
      "(off) Fold",
      "(off) Call 10",
      "(off) Raise",
    ]);
  });

  it("can't do anything without a connection, and says so", () => {
    const { text, buttons } = bar({}, { status: "lost" });
    expect(text).toContain("Reconnecting");
    expect(buttons.every((b) => b.startsWith("(off)"))).toBe(true);
  });
});

describe("while others play", () => {
  it("says whose turn it is", () => {
    const { text, buttons } = bar({ hand: others, me: idle });
    expect(text).toContain("Ben’s turn");
    expect(buttons).toEqual(["Sit out", "Get up"]);
  });

  it("waits with everyone after a restart", () => {
    const { text } = bar({
      me: idle,
      frozen: { left_ms: 90_000, missing: ["Ben", "Cleo"] },
    });
    expect(text).toContain("Waiting for Ben and Cleo to come back");
  });
});

describe("between hands", () => {
  const over = sampleHand({
    actor: -1,
    stage: "over",
    pots: [
      {
        amount: 240,
        seats: [1],
        wins: [{ seat: 1, amount: 240 }],
        name: "",
      },
    ],
  });

  it("says who won, and lets me show my cards", () => {
    const { text, buttons } = bar({
      hand: over,
      next_ms: 4000,
      me: { ...idle, can_show: true },
    });
    expect(text).toContain("Ben wins 240.");
    expect(text).toContain("Next hand in 4");
    expect(buttons).toContain("Show my cards");
  });

  it("starts with a second player, and then with the host", () => {
    const alone = { hand: null, session: null, running: false } as const;
    expect(bar({ ...alone, waiting: "players", me: idle }).text).toContain(
      "Waiting for another player",
    );
    const ready = bar({ ...alone, waiting: "host", me: idle });
    expect(ready.buttons).toContain("Start");
    const member = bar({
      ...alone,
      waiting: "host",
      me: { ...idle, host: false },
    });
    expect(member.text).toContain("Waiting for the host to start");
    expect(member.buttons).not.toContain("Start");
    const stand = bar({
      ...alone,
      waiting: "host",
      me: { ...idle, host: false, stands_in: true },
    });
    expect(stand.buttons).toContain("Start");
  });

  it("calls it resuming once a session is under way", () => {
    expect(
      bar({ hand: null, running: false, waiting: "host", me: idle }).buttons,
    ).toContain("Resume");
  });
});

describe("my seat", () => {
  const mine = (rest: object) => [
    sampleSeat("Ana", rest),
    ...base.seats.slice(1),
  ];

  const bust = {
    settings: { ...base.settings, rebuys: false },
    session: {
      id: "s1",
      hands: 3,
      players: [
        {
          user: base.me.id,
          name: "Ana",
          seat: -1,
          taken: 1000,
          chips: 0,
          hands: 3,
        },
      ],
    },
  };

  it("is gone with my chips where there are no rebuys", () => {
    const { text, buttons } = bar({
      ...bust,
      seats: mine({ chips: 0, leaving: true }),
      hand: sampleHand({ stage: "over", actor: -1 }),
      me: idle,
    });
    expect(text).toContain("You’re out of chips");
    expect(text).toContain("There are no rebuys here");
    expect(text).not.toContain("Your chips are kept");
    expect(buttons).toEqual([]);

    const after = bar({ ...bust, hand: others, me: watching });
    expect(after.text).toContain("There are no rebuys here");
    expect(after.buttons).toEqual([]);
  });

  it("gets no new chips once the session is ending", () => {
    const { text } = bar({
      seats: mine({ chips: 0, top_up: true }),
      hand: sampleHand({ stage: "over", actor: -1 }),
      ending: true,
      me: idle,
    });
    expect(text).not.toContain("You get new ones");
  });

  it("can be sat out, and taken up again", () => {
    const out = bar({ seats: mine({ out: true }), hand: others, me: idle });
    expect(out.text).toContain("You’re sitting out");
    expect(out.buttons).toEqual(["I’m back", "Get up"]);
  });

  it("waits for the big blind or pays it at once", () => {
    const { text, buttons } = bar({
      seats: mine({ owes: true }),
      hand: sampleHand({ actor: 1, players: [samplePlayer("Ben", 1)] }),
      me: idle,
    });
    expect(text).toContain("dealt in when the big blind reaches you");
    expect(buttons).toContain("Post 10 and play");
  });

  it("gets chips again, if there are rebuys", () => {
    const seats = mine({ chips: 0 });
    const hand = null;
    const broke = bar({ seats, hand, me: { ...idle, can_top_up: true } });
    expect(broke.text).toContain("You’re out of chips");
    expect(broke.buttons).toContain("Take 1,000 more");
    const none = bar({
      seats,
      hand,
      settings: { ...base.settings, rebuys: false },
      me: idle,
    });
    expect(none.text).toContain("no rebuys here");
    expect(none.buttons).not.toContain("Take 1,000 more");
    const last = bar({ seats, hand, ending: true, me: idle });
    expect(last.text).not.toContain("You can take more");
    expect(last.text).toContain("The session ends after this hand.");
  });

  it("offers chips by itself only once there are few", () => {
    const top = (chips: number) =>
      bar({
        seats: mine({ chips }),
        hand: others,
        me: { ...idle, can_top_up: true },
      }).buttons;
    expect(top(990)).toEqual(["Sit out", "Get up"]);
    expect(top(400)).toEqual(["Top up", "Sit out"]);
  });

  it("can be kept by somebody who was leaving it", () => {
    const { text, buttons } = bar({
      seats: mine({ leaving: true }),
      hand: others,
      me: idle,
    });
    expect(text).toContain("Your seat is free after this hand");
    expect(buttons).toEqual(["Stay"]);
  });
});

describe("without a seat", () => {
  it("points to the empty ones", () => {
    const free = bar({ hand: others, me: watching });
    expect(free.text).toContain("Pick an empty seat");
    expect(free.buttons).toEqual(["Take any seat"]);
    expect(
      bar({ hand: others, me: { ...watching, role: "guest" } }).text,
    ).toContain("Guests can only watch");
  });

  it("has a waiting list when all are taken", () => {
    const all = bar({ seats: full, me: watching });
    expect(all.text).toContain("Every seat is taken");
    expect(all.buttons).toEqual(["Join the waiting list"]);

    const person = (id: string) => ({ id, name: id, seat: -1, left_ms: 0 });
    const second = bar({
      seats: full,
      queue: [person("zoe"), person("ana")],
      me: watching,
    });
    expect(second.text).toContain("You’re 2nd on the waiting list");
    expect(second.buttons).toEqual(["Leave the list"]);

    const held = bar({
      queue: [{ ...person("ana"), seat: 3, left_ms: 22_000 }],
      me: watching,
    });
    expect(held.text).toContain("Seat 4 is yours for 22 seconds");
    expect(held.buttons).toEqual(["No, thanks", "Sit down"]);
  });

  it("waits for the host where seats are approved", () => {
    const { text, buttons } = bar({ me: { ...watching, asking: true } });
    expect(text).toContain("Waiting for the host to let you sit");
    expect(buttons).toEqual(["Cancel"]);
  });
});

describe("with a voice", () => {
  const move = {
    action: { kind: "raise", to: 200 },
    hand: 1,
    turn: 1,
    source: "voice",
  } as const;
  const on = { status: "on" } as const;
  const hears = (situation: "turn" | "question") =>
    ({ ...on, voice: { situation } }) as const;

  it("shows what it heard, and how to stop it", () => {
    const pending = { ...move, mode: "pause", ms: 700 } as const;
    const { html, text, buttons } = bar({}, { pending }, hears("turn"));
    expect(text).toContain("Heard: raise to 200");
    expect(text).toContain("Say “cancel” to stop it");
    expect(buttons).toEqual(["Cancel", "Now"]);
    // There isn't long to cancel, while "Now" may be where "Call" was.
    const atOnce = [...html.matchAll(/<button[^>]*data-at-once.*?<\/button>/g)];
    expect(atOnce).toHaveLength(1);
    expect(atOnce[0][0]).toContain("Cancel");
  });

  it("says which answer it waits for", () => {
    const asks = { ...move, mode: "ask", question: "Go all in?" } as const;
    expect(bar({}, { pending: asks }, hears("question")).text).toContain(
      "Say “confirm” or “cancel”",
    );
    const checks = { ...asks, question: "Did you say fold?", isCheck: true };
    expect(
      bar({}, { pending: checks as typeof asks }, hears("question")).text,
    ).toContain("Say “yes” or “no”");
    // Muted, or without voice, nobody would hear it.
    expect(bar({}, { pending: asks }, on).text).not.toContain("Say");
    const waits = { ...move, mode: "pause", ms: 700 } as const;
    expect(bar({}, { pending: waits }, on).text).not.toContain("Say");
  });

  it("opens the raise panel for “raise”, and says so", () => {
    const voice = { ...on, voice: { asksAmount: true } };
    const { text, buttons } = bar({}, {}, voice);
    expect(text).toContain("Raise to how much?");
    expect(buttons.slice(-2)).toEqual(["Back", "Raise to 20"]);
    const hand = sampleHand({ bet: 0, street: "flop" });
    const options = sampleOptions({ check: true, call: 0, min: 10 });
    expect(bar({ hand, me: { options } }, {}, voice).text).toContain(
      "Bet how much?",
    );
    expect(bar({}, {}, on).text).not.toContain("how much");
  });

  it("makes the buttons stand out after two misses", () => {
    const weak = { ...on, voice: { isWeak: true } };
    expect(bar({}, {}, weak).html).toMatch(/class="[^"]*weak/);
    expect(bar({}, {}, on).html).not.toMatch(/class="[^"]*weak/);
  });

  it("offers no showing of cards I have said I keep", () => {
    const hand = sampleHand({ stage: "over", actor: -1 });
    const me = { options: null, can_show: true };
    expect(bar({ hand, me }, {}, on).buttons).toContain("Show my cards");
    for (const voice of [{ mucked: 1 }, { isShowing: true }]) {
      expect(bar({ hand, me }, {}, { ...on, voice }).buttons).not.toContain(
        "Show my cards",
      );
    }
  });
});
