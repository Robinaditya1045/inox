import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { Plus, RefreshCw, Spade, WifiOff } from "lucide-react";
import { Alert } from "../components/common/Alert";
import { Button } from "../components/common/Button";
import { EmptyState } from "../components/common/EmptyState";
import { Skeleton } from "../components/common/Skeleton";
import { Spinner } from "../components/common/Spinner";
import { CreateTableModal } from "../components/game/CreateTableModal";
import { RecordList } from "../components/game/RecordList";
import { TableCard } from "../components/game/TableCard";
import { PageHeader } from "../components/layout/PageHeader";
import { InvitationList } from "../components/room/InvitationList";
import { useAuth } from "../hooks/useAuth";
import { useFriends } from "../hooks/useFriends";
import { useGamesAccess } from "../hooks/useGamesAccess";
import { useGameTables } from "../hooks/useGameTables";
import { useInvitationsByKind } from "../hooks/useInvitationsByKind";
import { gameService } from "../services/game/game.service";
import type { PastSession } from "../types/game";
import { friendsAt, sortTables } from "../utils/gamesLobby";
import styles from "./GamesPage.module.css";

const Games: React.FC = () => {
  const { user } = useAuth();
  const { friends } = useFriends();
  const { tables: invitations } = useInvitationsByKind();
  const { tables, failed, refresh } = useGameTables();
  const [record, setRecord] = useState<PastSession[] | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // The record only changes when a session ends, so once per visit will do. It waits for
  // the tables, which say whether the games program is there.
  const isUp = tables !== null;
  useEffect(() => {
    if (!isUp) return;
    let cancelled = false;
    gameService
      .record()
      .then((sessions) => {
        if (!cancelled) setRecord(sessions);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isUp]);

  const friendIds = useMemo(
    () => new Set(friends.map((friend) => friend.user_id)),
    [friends],
  );
  const ordered = useMemo(
    () => sortTables(tables ?? [], friendIds),
    [tables, friendIds],
  );

  const [isRetrying, setIsRetrying] = useState(false);
  const retry = useCallback(async () => {
    setIsRetrying(true);
    await refresh();
    setIsRetrying(false);
  }, [refresh]);

  const createButton = (size: "sm" | "md") => (
    <Button
      size={size}
      icon={<Plus size={15} />}
      onClick={() => setIsCreateOpen(true)}
    >
      Create table
    </Button>
  );

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<Spade size={19} />}
        title="Games"
        actions={isUp && createButton("sm")}
      />

      <div className={styles.scroll}>
        <div className={styles.content}>
          <section className={styles.intro} aria-label="Summary">
            <p className={styles.introTitle}>Poker</p>
            <p className={styles.introText}>
              Texas hold’em for 2 to 9 people. The chips are only for play.
            </p>
          </section>

          <InvitationList invitations={invitations} />

          <section className={styles.section} aria-labelledby="games-tables">
            <h2 id="games-tables">Open tables</h2>
            {failed && tables !== null && (
              <Alert tone="info">
                Games isn’t answering right now, so this list may be old.
              </Alert>
            )}
            {failed && tables === null ? (
              <EmptyState
                card
                as="h3"
                icon={<WifiOff size={24} />}
                title="Games is down right now"
                description="Films, chat and calls carry on. This page keeps trying."
                action={
                  <Button
                    variant="secondary"
                    icon={<RefreshCw size={14} />}
                    isLoading={isRetrying}
                    onClick={() => void retry()}
                  >
                    Try again
                  </Button>
                }
              />
            ) : tables === null ? (
              <div
                className={styles.grid}
                aria-busy="true"
                aria-label="Loading tables"
              >
                {[0, 1, 2].map((i) => (
                  <Skeleton
                    key={i}
                    width="100%"
                    height={101}
                    radius="var(--radius-xl)"
                  />
                ))}
              </div>
            ) : ordered.length === 0 ? (
              <EmptyState
                card
                as="h3"
                icon={<Spade size={24} />}
                title="No tables yet"
                description="Create one, then share the link or invite friends from there."
                action={createButton("md")}
              />
            ) : (
              <div className={styles.grid}>
                {ordered.map((table, i) => (
                  <TableCard
                    key={table.id}
                    table={table}
                    friends={friendsAt(table, friendIds)}
                    index={i}
                  />
                ))}
              </div>
            )}
          </section>

          {record && record.length > 0 && (
            <section className={styles.section} aria-labelledby="games-record">
              <h2 id="games-record">Your record</h2>
              <RecordList sessions={record} userId={user?.id ?? ""} />
            </section>
          )}
        </div>
      </div>

      <CreateTableModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
      />
    </div>
  );
};

export const GamesPage: React.FC = () => {
  const access = useGamesAccess();
  // To somebody who can't play yet, this address leads nowhere.
  if (access === "no") return <Navigate to="/" replace />;
  if (access === "unknown") {
    return (
      <div className={styles.waiting}>
        <Spinner size={28} label="Loading Games" />
      </div>
    );
  }
  return <Games />;
};
