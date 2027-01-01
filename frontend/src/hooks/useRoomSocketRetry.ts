import { useEffect } from "react";
import { wsService, type WSStatus } from "../services/ws/ws.service";

/** A little longer than the longest pause the socket makes between its own tries. */
const QUIET_MS = 11_000;

/** Starts the room's socket again after it has given up, for as long as it takes. */
export const useRoomSocketRetry = (roomId: string, status: WSStatus): void => {
  useEffect(() => {
    if (status !== "CLOSED") return;
    const timer = setTimeout(() => wsService.connect(roomId), QUIET_MS);
    return () => clearTimeout(timer);
  }, [roomId, status]);
};
