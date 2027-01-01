import { usePolling } from "./usePolling";
import { useRoom } from "./useRoom";

const DEFAULT_INTERVAL_MS = 15_000;

/**
 * Keeps the room list — and with it each room's "now streaming" state — fresh
 * while the lobby is on screen.
 */
export const useRoomListPolling = (intervalMs = DEFAULT_INTERVAL_MS) => {
  const { refreshRooms } = useRoom();
  usePolling(refreshRooms, intervalMs);
};
