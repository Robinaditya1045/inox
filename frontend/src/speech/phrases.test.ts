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

  it("leans towards the words said most", () => {
    expect([count("call"), count("fold"), count("check")]).toEqual([
      90, 60, 60,
    ]);
    expect([count("[unk]"), count("[unk] [unk]")]).toEqual([150, 100]);
  });
});
