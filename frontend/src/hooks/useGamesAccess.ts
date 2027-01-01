import { useEffect, useState } from "react";
import { gameService } from "../services/game/game.service";
import { type GamesAccess, settleAccess } from "../utils/gamesAccess";
import { useAuth } from "./useAuth";

// The rail, the sidebar and the pages all ask; they share one request per login.
let shared: { userId: string; answer: Promise<GamesAccess> } | null = null;

function ask(userId: string): Promise<GamesAccess> {
  if (shared?.userId !== userId) {
    const answer = settleAccess(userId, gameService.access, localStorage);
    const asked = { userId, answer };
    shared = asked;
    // While it is down, the next page to ask tries again.
    answer.then((access) => {
      if (access === "down" && shared === asked) shared = null;
    });
  }
  return shared!.answer;
}

/** Whether this person can see Games. Until that is known, nothing of it is shown. */
export const useGamesAccess = (): GamesAccess => {
  const userId = useAuth().user?.id;
  const [known, setKnown] = useState<{ userId: string; access: GamesAccess }>();

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    ask(userId).then((access) => {
      if (!cancelled) setKnown({ userId, access });
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return known && known.userId === userId ? known.access : "unknown";
};
