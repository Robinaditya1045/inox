import type {
  PastSession,
  RoomInvitation,
  RoomKind,
  TableInfo,
} from "../types";
import { list } from "./poker/cards";

/** Where a room opens: a poker table has a page of its own. */
export const roomPath = (id: string, kind: RoomKind | undefined): string =>
  kind === "game" ? `/games/table/${id}` : `/room/${id}`;

export const isTableInvitation = (invitation: RoomInvitation): boolean =>
  invitation.room_kind === "game";

/** The names of somebody's friends at a table. */
export const friendsAt = (
  table: TableInfo,
  friendIds: ReadonlySet<string>,
): string[] =>
  table.players.filter((p) => friendIds.has(p.id)).map((p) => p.name);

export function sayFriends(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is here`;
  if (names.length < 4) return `${list(names)} are here`;
  return `${list([...names.slice(0, 2), `${names.length - 2} more friends`])} are here`;
}

/** Tables with friends first, then those being played. The rest stay as they came. */
export function sortTables(
  tables: TableInfo[],
  friendIds: ReadonlySet<string>,
): TableInfo[] {
  const worth = (table: TableInfo) =>
    friendsAt(table, friendIds).length * 2 + (table.playing ? 1 : 0);
  return [...tables].sort((a, b) => worth(b) - worth(a));
}

/** Somebody's place in a finished session and the chips they won, or null if not in it. */
export function myResult(
  session: PastSession,
  userId: string,
): { place: number; of: number; won: number } | null {
  const results = session.players.map((p) => p.chips - p.taken);
  const won = results[session.players.findIndex((p) => p.id === userId)];
  if (won === undefined) return null;
  return {
    place: results.filter((other) => other > won).length + 1,
    of: results.length,
    won,
  };
}

/** 1st, 2nd, 3rd, 4th… */
export function ordinal(n: number): string {
  const teen = n % 100 > 10 && n % 100 < 14;
  const ending = teen ? "th" : ["th", "st", "nd", "rd"][n % 10];
  return `${n}${ending ?? "th"}`;
}
