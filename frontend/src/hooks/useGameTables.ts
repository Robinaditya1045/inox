import { useCallback, useState } from "react";
import { gameService } from "../services/game/game.service";
import type { TableInfo } from "../types/game";
import { logger } from "../utils/logger";
import { usePolling } from "./usePolling";
import { useRoom } from "./useRoom";

const INTERVAL_MS = 15_000;

/** The open tables, and invitations to them, kept fresh while they are on screen. */
export const useGameTables = () => {
  const { refreshInvitations } = useRoom();
  const [tables, setTables] = useState<TableInfo[] | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    void refreshInvitations();
    try {
      setTables(await gameService.listTables());
      setFailed(false);
    } catch (err) {
      logger.warn("useGameTables: can't load the tables", { err });
      setFailed(true);
    }
  }, [refreshInvitations]);
  usePolling(refresh, INTERVAL_MS);

  return { tables, failed, refresh };
};
