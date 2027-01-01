import { apiClient } from "../../api/client";
import type {
  PastHand,
  PastSession,
  TableInfo,
  TableSettings,
} from "../../types/game";
import { gamesBaseUrl, gamesSocketUrl } from "../../utils/gamesUrl";

const baseUrl = gamesBaseUrl(import.meta.env, window.location.hostname);

/** The games program: a server of its own, with the same logins as the rest of Inox. */
export const gameService = {
  access: () => apiClient.get<{ allowed: boolean }>("/access", { baseUrl }),

  listTables: () => apiClient.get<TableInfo[]>("/tables", { baseUrl }),

  createTable: (table: {
    name: string;
    is_private: boolean;
    settings: TableSettings;
  }) =>
    apiClient.post<Omit<TableInfo, "players" | "hand" | "playing">>(
      "/tables",
      table,
      { baseUrl },
    ),

  /** Once a hand is running they count from the next one. */
  changeSettings: (tableId: string, settings: TableSettings) =>
    apiClient.patch<TableSettings>(`/tables/${tableId}/settings`, settings, {
      baseUrl,
    }),

  /** Finished hands, the newest first. */
  hands: (tableId: string, before?: number) =>
    apiClient.get<PastHand[]>(`/tables/${tableId}/hands`, {
      baseUrl,
      params: before ? { before } : undefined,
    }),

  /** Every session this person has played, at any table. */
  record: () => apiClient.get<PastSession[]>("/sessions", { baseUrl }),

  socketUrl: (tableId: string, seen: string) =>
    gamesSocketUrl(
      baseUrl,
      tableId,
      localStorage.getItem("inox_session_id") ?? "",
      seen,
    ),
};
