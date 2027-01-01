import { describe, expect, it } from "vitest";
import { leadsAway, type LinkClick } from "./linkGuard";

const here = "https://inox.example/games/table/one";
const click: LinkClick = {
  href: "https://inox.example/friends",
  target: "",
  isPlain: true,
};

describe("a link followed from the table", () => {
  it("leads away to another page of Inox", () => {
    expect(leadsAway(click, here)).toBe("/friends");
    expect(
      leadsAway({ ...click, href: "https://inox.example/games?tab=x#a" }, here),
    ).toBe("/games?tab=x#a");
  });

  it("doesn't when it opens somewhere else or stays here", () => {
    expect(leadsAway({ ...click, target: "_blank" }, here)).toBeNull();
    expect(leadsAway({ ...click, isPlain: false }, here)).toBeNull();
    expect(leadsAway({ ...click, href: here }, here)).toBeNull();
    expect(leadsAway({ ...click, href: `${here}#top` }, here)).toBeNull();
    expect(leadsAway({ ...click, href: "" }, here)).toBeNull();
    expect(
      leadsAway({ ...click, href: "mailto:a@b.example" }, here),
    ).toBeNull();
  });
});
