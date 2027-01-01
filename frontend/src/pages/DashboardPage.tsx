import React, { useMemo, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { useRoom } from "../hooks/useRoom";
import { useInvitationsByKind } from "../hooks/useInvitationsByKind";
import { useMediaLibrary } from "../hooks/useMediaLibrary";
import { useRoomListPolling } from "../hooks/useRoomListPolling";
import { Button } from "../components/common/Button";
import { Skeleton } from "../components/common/Skeleton";
import { EmptyState } from "../components/common/EmptyState";
import { PageHeader } from "../components/layout/PageHeader";
import { CreateRoomModal } from "../components/room/CreateRoomModal";
import { InvitationList } from "../components/room/InvitationList";
import { RoomCard } from "../components/room/RoomCard";
import { StreamingRoomCard } from "../components/room/StreamingRoomCard";
import { Logo } from "../components/common/Logo";
import { Tv, Plus } from "lucide-react";
import type { Room } from "../types/room";
import {
  describeMedia,
  isStreaming,
  sortRoomsByActivity,
} from "../utils/roomActivity";
import styles from "./DashboardPage.module.css";

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const { rooms, hasLoadedRooms } = useRoom();
  // Invitations to a game are on the Games page.
  const { rooms: invitations } = useInvitationsByKind();
  // Titles and artwork for what rooms are playing come from the media library.
  const { assets: library } = useMediaLibrary();
  useRoomListPolling();
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Only a first load shows skeletons; later refreshes (creating a room, joining)
  // keep the list on screen instead of blanking it.
  const showSkeleton = !hasLoadedRooms && rooms.length === 0;

  // Rooms playing something get their own section at the top; everything else
  // follows, with rooms people are sitting in ahead of empty ones.
  const { streaming, others } = useMemo(() => {
    const ordered = sortRoomsByActivity(rooms);
    return {
      streaming: ordered.filter(isStreaming),
      others: ordered.filter((room) => !isStreaming(room)),
    };
  }, [rooms]);

  const previewOf = (room: Room) =>
    describeMedia(
      room.activity?.media_url || room.current_media_url || "",
      library,
      room.activity?.kind,
    );

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<Logo size={22} glyphOnly />}
        title="Lobby"
        actions={
          <Button
            size="sm"
            icon={<Plus size={15} />}
            onClick={() => setIsCreateOpen(true)}
          >
            Create room
          </Button>
        }
      />

      <div className={styles.scroll}>
        <div className={styles.content}>
          <section className={styles.hero} aria-label="Summary">
            <p className={styles.heroTitle}>
              Welcome back, {user?.username ?? "there"}
            </p>
            <p className={styles.heroMeta}>
              {rooms.length === 0 ? (
                hasLoadedRooms ? (
                  "Nothing's on yet. Start a room and bring people in."
                ) : (
                  "Checking what's on…"
                )
              ) : (
                <>
                  <strong>{rooms.length}</strong>{" "}
                  {rooms.length === 1 ? "room" : "rooms"} open
                  {streaming.length > 0 && (
                    <>
                      , <strong>{streaming.length}</strong> streaming now
                    </>
                  )}
                  {invitations.length > 0 && (
                    <>
                      , <strong>{invitations.length}</strong>{" "}
                      {invitations.length === 1 ? "invite" : "invites"} waiting
                    </>
                  )}
                </>
              )}
            </p>
          </section>

          <InvitationList invitations={invitations} />

          {/* Now streaming */}
          {streaming.length > 0 && (
            <section
              className={styles.section}
              aria-labelledby="lobby-streaming"
            >
              <div className={styles.sectionHeader}>
                <h2 id="lobby-streaming">Now streaming</h2>
              </div>
              <div className={styles.streamGrid}>
                {streaming.map((room, i) => (
                  <StreamingRoomCard
                    key={room.id}
                    room={room}
                    index={i}
                    preview={previewOf(room)}
                    featured={streaming.length === 1}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Every other room */}
          {(others.length > 0 || streaming.length === 0) && (
            <section className={styles.section} aria-labelledby="lobby-rooms">
              <div className={styles.sectionHeader}>
                <h2 id="lobby-rooms">
                  {streaming.length > 0 ? "Other rooms" : "Active rooms"}
                </h2>
              </div>

              {showSkeleton ? (
                <div
                  className={styles.grid}
                  aria-busy="true"
                  aria-label="Loading rooms"
                >
                  {[0, 1, 2].map((i) => (
                    <div key={i} className={styles.skeletonCard}>
                      <Skeleton
                        width={116}
                        height={65}
                        radius="var(--radius-md)"
                      />
                      <div className={styles.skeletonLines}>
                        <Skeleton width={`${72 - i * 14}%`} height={12} />
                        <Skeleton width="30%" height={9} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : rooms.length === 0 ? (
                <EmptyState
                  card
                  as="h3"
                  icon={<Tv size={24} />}
                  title="No rooms are active right now"
                  description="Start a watch party, then share the link or invite friends from inside the room."
                  action={
                    <Button
                      variant="primary"
                      icon={<Plus size={14} />}
                      onClick={() => setIsCreateOpen(true)}
                    >
                      Create room
                    </Button>
                  }
                />
              ) : (
                <div className={styles.grid}>
                  {others.map((room, i) => (
                    <RoomCard
                      key={room.id}
                      room={room}
                      index={i}
                      preview={previewOf(room)}
                    />
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      <CreateRoomModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
      />
    </div>
  );
};
