import { describe, expect, it } from "vitest";
import type { GameState } from "../../types/game";
import { sampleHand, sampleState } from "../../utils/poker/sampleTable";
import { TABLE_PREFS, TablePrefsContext } from "../../hooks/useTablePrefs";
import { renderGame, type SampleVoice } from "./sampleGame";
import { VoiceStrip } from "./VoiceStrip";

const mine = sampleState();
const notMine = { ...mine.me, options: null };
const theirs = sampleState({ hand: sampleHand({ actor: 1 }), me: notMine });
const strip = (
  voice: SampleVoice,
  state: GameState = theirs,
  game: Parameters<typeof renderGame>[1] = {},
) =>
  renderGame(<VoiceStrip onSettings={() => {}} />, { state, ...game }, voice);
const on = { status: "on" } as const;

describe("the voice strip", () => {
  it("offers voice to people with a seat, and to nobody else", () => {
    const { text, buttons } = strip({ status: "off" });
    expect(text).toContain("“raise to two hundred”");
    expect(buttons).toEqual(["Play by voice"]);
    const watching = sampleState({ me: { ...notMine, seat: -1 } });
    expect(strip({ status: "off" }, watching).html).toBe("");
  });

  it("says what it waits for while it starts", () => {
    const { text, buttons } = strip({ status: "starting" });
    expect(text).toContain("Getting ready to listen");
    expect(buttons).toEqual(["Voice settings"]);
  });

  it.each([
    ["blocked", "blocks the microphone"],
    ["missing", "No microphone"],
    ["silent", "No sound"],
    ["no-space", "free space"],
    ["failed", "didn’t load"],
  ] as const)("says what is wrong when it is %s", (status, words) => {
    const { text, buttons } = strip({ status });
    expect(text).toContain(words);
    expect(buttons).toEqual(["Try again", "Voice settings"]);
  });

  it.each([
    ["it is nobody's turn", {}, theirs, "Just talking"],
    ["I am muted", { isMuted: true }, mine, "You’re muted. Hold to talk"],
    [
      "I have to answer",
      { voice: { situation: "question" } },
      mine,
      "Listening for your answer",
    ],
    [
      "my turn has come",
      { voice: { situation: "turn" } },
      mine,
      "Listening for your move",
    ],
    [
      "it asks how much",
      { voice: { situation: "amount" } },
      mine,
      "Listening for the amount",
    ],
    [
      "a hand is over",
      { voice: { situation: "after" } },
      theirs,
      "Say “show” or “muck”",
    ],
    [
      "the key is held",
      { voice: { situation: "key", isHeld: true } },
      theirs,
      "“what’s the pot?”",
    ],
    [
      "the key is held on my turn",
      { voice: { situation: "key", isHeld: true } },
      mine,
      "Listening for your move",
    ],
    [
      "I asked something",
      { voice: { situation: "key", isHeld: true, note: "The pot is 15." } },
      theirs,
      "The pot is 15.",
    ],
    [
      "it missed me twice",
      { voice: { situation: "turn", isWeak: true, heard: "… cold" } },
      mine,
      "It heard “… cold”. The buttons work too.",
    ],
    [
      "it heard nothing twice",
      { voice: { situation: "turn", isWeak: true, heard: "" } },
      mine,
      "Voice keeps missing you. The buttons work too.",
    ],
    [
      "my cards are about to be shown",
      { voice: { isShowing: true } },
      theirs,
      "Showing your cards. Say “no” to stop it",
    ],
  ] as [string, SampleVoice, GameState, string][])(
    "says what counts when %s",
    (_, voice, state, words) => {
      const { text, buttons } = strip({ ...on, ...voice }, state);
      expect(text).toContain(words);
      expect(buttons).toEqual([
        expect.stringContaining("Hold to talk"),
        "Voice settings",
      ]);
    },
  );

  it("asks people who listen only while they hold to do so", () => {
    const { text } = renderGame(
      <TablePrefsContext.Provider value={{ ...TABLE_PREFS, holdOnly: true }}>
        <VoiceStrip onSettings={() => {}} />
      </TablePrefsContext.Provider>,
      { state: mine },
      on,
    );
    expect(text).toMatch(/^Hold to talk, and say your move/);
  });

  it("shows whether it listens, and whether it hears me", () => {
    const light = (voice: SampleVoice) =>
      /data-light="(\w+)"/.exec(strip({ ...on, ...voice }).html)?.[1];
    expect(light({})).toBe("ready");
    expect(light({ voice: { situation: "turn" } })).toBe("listening");
    expect(
      light({ voice: { situation: "turn" }, view: { isSpeaking: true } }),
    ).toBe("hearing");
    // People talk, and nobody listens to them.
    expect(light({ view: { isSpeaking: true } })).toBe("ready");
  });

  it("tells a screen reader what was heard", () => {
    const pending = {
      action: { kind: "call" },
      hand: 1,
      turn: 1,
      source: "voice",
      mode: "pause",
      ms: 700,
    } as const;
    const { html } = strip(on, mine, { pending });
    expect(html).toMatch(/role="status"[^>]*>Heard: call 10\./);
  });

  it("makes room for the voice check, except on my turn", () => {
    const check = { step: 1, phrase: "Call", hint: null, result: null };
    const checking = strip({ ...on, view: { check } });
    expect(checking.text).toContain("Say: “Call”");
    expect(checking.text).toContain("Listening for the voice check");
    expect(checking.html).toContain('data-light="listening"');
    const done = {
      ...check,
      result: { right: 4, sure: 0.95, isUnsafe: false, advice: [] },
    };
    expect(strip({ ...on, view: { check: done } }).text).toContain(
      "Just talking",
    );
    const { text } = strip(
      {
        ...on,
        view: { check, isCheckPaused: true },
        voice: { situation: "turn" },
      },
      mine,
    );
    expect(text).not.toContain("Say: “Call”");
    expect(text).toContain("The voice check comes after your move");
  });
});
