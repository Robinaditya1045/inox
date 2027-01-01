import { describe, expect, it } from "vitest";
import { parseCommand } from "./commands";
import { wordsToNumber } from "./numbers";
import { turnPhrases } from "./phrases";

describe("turnPhrases", () => {
  const phrases = turnPhrases();
  const count = (phrase: string) => phrases.filter((p) => p === phrase).length;

  it("offers the engine nothing the game wouldn't understand", () => {
    const strays = phrases.filter(
      (p) => !p.includes("[unk]") && !parseCommand(p),
    );
    expect(strays).toEqual([]);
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
