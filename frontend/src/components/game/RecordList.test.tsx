import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PastSession } from "../../types/game";
import { RecordList } from "./RecordList";

const session: PastSession = {
  id: "s1",
  room_id: "t1",
  name: "Friday poker",
  hands: 42,
  started_at: "2027-01-01T20:00:00Z",
  ended_at: "2027-01-01T23:10:00Z",
  players: [
    { id: "ben", name: "Ben", taken: 1000, chips: 2400, hands: 42 },
    { id: "ana", name: "Ana", taken: 2000, chips: 1000, hands: 40 },
    { id: "", name: "Gone", taken: 1000, chips: 600, hands: 9 },
  ],
};

describe("somebody's record", () => {
  const text = renderToStaticMarkup(
    <RecordList sessions={[session]} userId="ana" />,
  )
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ");

  it("says how they finished", () => {
    expect(text).toContain("Friday poker");
    expect(text).toContain("3rd of 3");
    expect(text).toContain("−1,000");
    expect(text).toContain("42 hands");
  });

  it("names everybody, whoever won most first, and them as you", () => {
    expect(text).toMatch(/Ben \+1,400.*You −1,000.*Gone −400/);
  });
});
