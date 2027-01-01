import { describe, expect, it } from "vitest";
import type { PastSession, RoomInvitation, TableInfo } from "../types";
import {
  friendsAt,
  isTableInvitation,
  myResult,
  ordinal,
  roomPath,
  sayFriends,
  sortTables,
} from "./gamesLobby";
import { DEFAULT_SETTINGS } from "./poker/settings";

const table = (
  id: string,
  players: string[] = [],
  rest: Partial<TableInfo> = {},
): TableInfo => ({
  id,
  name: id,
  is_private: false,
  owner_id: "x",
  settings: DEFAULT_SETTINGS,
  players: players.map((name) => ({ id: name.toLowerCase(), name })),
  hand: 0,
  playing: false,
  ...rest,
});

describe("the list of tables", () => {
  const friends = new Set(["ben", "cleo"]);

  it("has friends first, then what is being played, then the rest as they came", () => {
    const tables = [
      table("empty"),
      table("strangers", ["Dev", "Eve"], { playing: true, hand: 4 }),
      table("one friend", ["Dev", "Ben"]),
      table("another"),
      table("two friends", ["Ben", "Cleo"]),
    ];
    expect(sortTables(tables, friends).map((t) => t.id)).toEqual([
      "two friends",
      "one friend",
      "strangers",
      "empty",
      "another",
    ]);
  });

  it("names the friends who sit there", () => {
    expect(friendsAt(table("t", ["Dev", "Ben", "Cleo"]), friends)).toEqual([
      "Ben",
      "Cleo",
    ]);
    expect(sayFriends([])).toBe("");
    expect(sayFriends(["Ben"])).toBe("Ben is here");
    expect(sayFriends(["Ben", "Cleo"])).toBe("Ben and Cleo are here");
    expect(sayFriends(["Ben", "Cleo", "Dev", "Eve"])).toBe(
      "Ben, Cleo and 2 more friends are here",
    );
  });
});

describe("where a room opens", () => {
  it("is the table for a game, and the room for anything else", () => {
    expect(roomPath("7", "game")).toBe("/games/table/7");
    expect(roomPath("7", "watch")).toBe("/room/7");
    // From a backend that doesn't know about games yet.
    expect(roomPath("7", undefined)).toBe("/room/7");
  });

  it("splits invitations the same way", () => {
    const invitation = (room_kind?: "watch" | "game") =>
      ({ id: "i", room_kind }) as RoomInvitation;
    expect(isTableInvitation(invitation("game"))).toBe(true);
    expect(isTableInvitation(invitation("watch"))).toBe(false);
    expect(isTableInvitation(invitation())).toBe(false);
  });
});

describe("how a session ended for me", () => {
  const session = (...results: [string, number, number][]) =>
    ({
      players: results.map(([id, taken, chips]) => ({
        id,
        name: id,
        taken,
        chips,
        hands: 9,
      })),
    }) as PastSession;

  it("is my place and what I won or lost", () => {
    const evening = session(
      ["ben", 1000, 2400],
      ["ana", 1000, 1000],
      ["cleo", 2000, 600],
    );
    expect(myResult(evening, "ben")).toEqual({ place: 1, of: 3, won: 1400 });
    expect(myResult(evening, "ana")).toEqual({ place: 2, of: 3, won: 0 });
    expect(myResult(evening, "cleo")).toEqual({ place: 3, of: 3, won: -1400 });
    expect(myResult(evening, "dev")).toBeNull();
  });

  it("has its place in words", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
    ]);
  });

  it("shares a place between equal results", () => {
    const even = session(
      ["ben", 1000, 1200],
      ["cleo", 1000, 1200],
      ["ana", 1000, 600],
    );
    expect(myResult(even, "cleo")).toMatchObject({ place: 1 });
    expect(myResult(even, "ana")).toMatchObject({ place: 3 });
  });
});
