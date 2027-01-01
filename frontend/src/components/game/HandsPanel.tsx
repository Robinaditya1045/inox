import React, { useEffect, useState } from "react";
import { useGame } from "../../hooks/useGame";
import { gameService } from "../../services/game/game.service";
import type { PastHand } from "../../types/game";
import { Button } from "../common/Button";
import { Skeleton } from "../common/Skeleton";
import { PastHandItem } from "./PastHandItem";
import { StandingsTable } from "./StandingsTable";
import styles from "./HandsPanel.module.css";

const PAGE = 20;
// A finished hand is written down a moment after everyone has seen it end.
const WRITTEN_MS = 600;

/** How the session stands, and every hand of this table that is over. */
export const HandsPanel: React.FC = () => {
  const { state } = useGame();
  const [hands, setHands] = useState<PastHand[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const tableId = state?.id;
  const hand = state?.hand;
  const isOver = !hand || hand.stage === "over";
  // Changes when a hand ends, and again when somebody shows their cards after it.
  const newest = isOver ? `${hand?.number}.${hand?.shown.length}` : null;
  useEffect(() => {
    if (!tableId) return;
    let cancelled = false;
    const load = () =>
      gameService
        .hands(tableId)
        .then((page) => {
          if (cancelled) return;
          setFailed(false);
          setHands((old) => {
            if (old === null) setHasMore(page.length === PAGE);
            const last = page.at(-1)?.number ?? 0;
            return [...page, ...(old ?? []).filter((h) => h.number < last)];
          });
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    const timer = setTimeout(load, newest === null ? 0 : WRITTEN_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tableId, newest]);

  if (!state) return null;
  const standings = state.session ?? state.last_session;

  const loadMore = async () => {
    setIsLoading(true);
    try {
      const page = await gameService.hands(state.id, hands?.at(-1)?.number);
      setHands((old) => [...(old ?? []), ...page]);
      setHasMore(page.length === PAGE);
    } catch {
      setFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={styles.panel}>
      {standings && standings.hands > 0 && (
        <section>
          <h3>{state.session ? "This session" : "Last session"}</h3>
          <StandingsTable standings={standings} userId={state.me.id} />
        </section>
      )}
      <section>
        <h3>Hands</h3>
        {hands === null && !failed && (
          <div className={styles.loading} aria-busy="true">
            {[80, 60, 70].map((w) => (
              <Skeleton key={w} width={`${w}%`} />
            ))}
          </div>
        )}
        {failed && (
          <p className={styles.empty}>The hands can’t be loaded right now.</p>
        )}
        {hands?.length === 0 && (
          <p className={styles.empty}>
            Every hand is kept here once it is over. Cards nobody showed stay
            hidden.
          </p>
        )}
        {hands?.map((hand) => (
          <PastHandItem
            key={`${hand.session}.${hand.number}`}
            hand={hand}
            userId={state.me.id}
          />
        ))}
        {hasMore && (
          <Button
            variant="ghost"
            size="sm"
            fullWidth
            isLoading={isLoading}
            onClick={() => void loadMore()}
          >
            Older hands
          </Button>
        )}
      </section>
    </div>
  );
};
