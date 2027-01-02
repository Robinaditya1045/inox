import { describe, expect, it } from "vitest";
import { parseAmount, parseCommand } from "./commands";
import { wordsToNumber } from "./numbers";
import {
  afterHandPhrases,
  amountPhrases,
  questionPhrases,
  TALK,
  talkKeyPhrases,
  turnPhrases,
} from "./phrases";

const isTalk = (phrase: string) =>
  phrase.includes("[unk]") || TALK.includes(phrase);

describe("turnPhrases", () => {
  const phrases = turnPhrases();
  const count = (phrase: string) => phrases.filter((p) => p === phrase).length;

  it("offers the engine nothing the game wouldn't understand", () => {
    const strays = phrases.filter((p) => !isTalk(p) && !parseCommand(p));
    expect(strays).toEqual([]);
  });

  // Without them "sure" and "raised", said to a friend, come back as commands.
  it("teaches it some table talk that does nothing", () => {
    expect(["sure", "raised", "good call"].map(count)).toEqual([12, 12, 12]);
    expect(TALK.filter((p) => parseCommand(p))).toEqual([]);
  });

  it("never offers a bare number, which would compete with “call”", () => {
    expect(phrases.filter((p) => wordsToNumber(p.split(" ")) !== null)).toEqual(
      [],
    );
  });

  // Left out, "bet a hundred" comes back as a certain "bet two hundred".
  it.each(["raise to", "raise by", "raise", "bet", "make it", "raise it to"])(
    "offers “%s a hundred” and “a thousand”",
    (lead) => {
      expect(count(`${lead} a hundred`)).toBeGreaterThan(0);
      expect(count(`${lead} a thousand`)).toBeGreaterThan(0);
    },
  );

  it("leans towards the words said most", () => {
    expect([count("call"), count("fold"), count("check")]).toEqual([
      90, 60, 60,
    ]);
    expect([count("[unk]"), count("[unk] [unk]")]).toEqual([150, 100]);
  });
});

describe("the lists for other moments", () => {
  it("adds “yes” while the table asks something", () => {
    expect(questionPhrases()).toEqual(
      expect.arrayContaining([...turnPhrases(), "yes", "yeah"]),
    );
  });

  it("expects amounts after “Raise to how much?”, and never the word “to”", () => {
    const phrases = amountPhrases();
    expect(phrases.filter((p) => parseAmount(p)).length).toBeGreaterThan(200);
    expect(phrases.filter((p) => p.split(" ").includes("to"))).toEqual([]);
    const strays = phrases.filter(
      (p) => !isTalk(p) && !parseAmount(p) && !parseCommand(p),
    );
    expect(strays).toEqual([]);
  });

  it("expects only showing or hiding cards after a hand", () => {
    const kinds = afterHandPhrases()
      .filter((p) => !p.includes("[unk]"))
      .map((p) => parseCommand(p)?.kind);
    expect(new Set(kinds)).toEqual(
      new Set(["show", "muck", "cancel", undefined]),
    );
  });

  it("expects everything while the talk key is held", () => {
    const kinds = new Set(talkKeyPhrases().map((p) => parseCommand(p)?.kind));
    for (const kind of [
      "call",
      "raise-to",
      "show",
      "sit-out",
      "sit-in",
      "ask-pot",
      "ask-call",
    ]) {
      expect(kinds).toContain(kind);
    }
  });
});
