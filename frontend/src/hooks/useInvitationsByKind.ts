import { useMemo } from "react";
import { isTableInvitation } from "../utils/gamesLobby";
import { useRoom } from "./useRoom";

/** Pending invitations: those to watch something, and those to a game. */
export const useInvitationsByKind = () => {
  const { invitations } = useRoom();
  return useMemo(
    () => ({
      rooms: invitations.filter((inv) => !isTableInvitation(inv)),
      tables: invitations.filter(isTableInvitation),
    }),
    [invitations],
  );
};
