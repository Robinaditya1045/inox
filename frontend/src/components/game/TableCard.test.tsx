import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { TableInfo } from "../../types/game";
import { DEFAULT_SETTINGS } from "../../utils/poker/settings";
import { TableCard } from "./TableCard";

const card = (rest: Partial<TableInfo>, friends: string[] = []) => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TableCard
        table={{
          id: "t1",
          name: "Friday poker",
          is_private: false,
          owner_id: "ana",
          settings: DEFAULT_SETTINGS,
          players: [],
          hand: 0,
          playing: false,
          ...rest,
        }}
        friends={friends}
        index={0}
      />
    </MemoryRouter>,
  );
  return { html, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") };
};
const people = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));

describe("a table on the Games page", () => {
  it("leads there, and says what is played", () => {
    const { html, text } = card({});
    expect(html).toContain('href="/games/table/t1"');
    expect(text).toContain("Friday poker");
    expect(text).toContain("Blinds 5 / 10");
    expect(text).toContain("Nobody is sitting");
    expect(html).not.toContain("Private");
  });

  it("says when a hand is running and how many seats are taken", () => {
    const { text } = card({ players: people(4), playing: true, hand: 12 });
    expect(text).toContain("4 of 6 seats");
    expect(text).toContain("Playing hand 12");
  });

  it("says when it is full, and that it is private", () => {
    const { html, text } = card({ players: people(6), is_private: true });
    expect(text).toContain("All 6 seats taken");
    expect(html).toContain('aria-label="Private"');
  });

  it("names friends", () => {
    expect(card({ players: people(2) }, ["Ben"]).text).toContain("Ben is here");
  });
});
