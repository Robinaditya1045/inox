import { describe, expect, it } from "vitest";
import { readCard, sayCards } from "./cards";

describe("cards", () => {
  it("have a rank, a suit and a name", () => {
    expect(readCard("Ks")).toEqual({
      rank: "K",
      suit: "spades",
      name: "king of spades",
    });
    expect(readCard("Th")).toEqual({
      rank: "10",
      suit: "hearts",
      name: "10 of hearts",
    });
    expect(readCard("2c").name).toBe("2 of clubs");
    expect(readCard("Ad").name).toBe("ace of diamonds");
    expect(readCard("Jd").name).toBe("jack of diamonds");
    expect(readCard("Qc").name).toBe("queen of clubs");
  });

  it("are read out as a list", () => {
    expect(sayCards([])).toBe("");
    expect(sayCards(["Ks"])).toBe("king of spades");
    expect(sayCards(["Ks", "Kd"])).toBe("king of spades and king of diamonds");
    expect(sayCards(["2c", "9h", "Ad"])).toBe(
      "2 of clubs, 9 of hearts and ace of diamonds",
    );
  });
});
