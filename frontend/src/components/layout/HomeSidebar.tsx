import React, { useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useRoom } from "../../hooks/useRoom";
import { useFriends } from "../../hooks/useFriends";
import { useInvitationActions } from "../../hooks/useInvitationActions";
import { useCommunityUnread } from "../../hooks/useCommunityUnread";
import { useGamesAccess } from "../../hooks/useGamesAccess";
import { useInvitationsByKind } from "../../hooks/useInvitationsByKind";
import { CreateRoomModal } from "../room/CreateRoomModal";
import { Badge } from "../common/Badge";
import { Button } from "../common/Button";
import { IconButton } from "../common/IconButton";
import { Avatar } from "../common/Avatar";
import { Skeleton } from "../common/Skeleton";
import { EmptyState } from "../common/EmptyState";
import { UserTray } from "../room/UserTray";
import {
  Plus,
  Lock,
  Bell,
  Check,
  X,
  Users,
  Tv,
  Radio,
  Megaphone,
  Spade,
} from "lucide-react";
import { stagger } from "../../utils/motion";
import {
  isStreaming,
  sortRoomsByActivity,
  viewersOf,
} from "../../utils/roomActivity";
import styles from "./HomeSidebar.module.css";

export const HomeSidebar: React.FC = () => {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const { rooms, activeRoom, hasLoadedRooms } = useRoom();
  const { rooms: invitations, tables: tableInvitations } =
    useInvitationsByKind();
  const gamesAccess = useGamesAccess();
  const { friends, incomingRequests } = useFriends();
  const invites = useInvitationActions();
  const unreadUpdates = useCommunityUnread();
  // The lobby page itself lists the invitations, in full and right beside this.
  const showInvites = useLocation().pathname !== "/" && invitations.length > 0;

  const showSkeleton = !hasLoadedRooms && rooms.length === 0;
  // Same order as the lobby: streaming rooms first, then occupied, then empty.
  const orderedRooms = useMemo(() => sortRoomsByActivity(rooms), [rooms]);

  return (
    <>
      <aside className={styles.sidebar} aria-label="Rooms and invitations">
        <div className={styles.header}>
          <span className={styles.headerTitle}>Lobby</span>
          <IconButton
            label="Create a room"
            size="sm"
            onClick={() => setIsCreateOpen(true)}
            tooltipSide="bottom"
          >
            <Plus size={17} />
          </IconButton>
        </div>

        <div className={styles.scroll}>
          {/* Friends and Community: the lobby's other destinations, kept above the
              room list so a waiting request or a new update is visible without
              opening the page. */}
          <nav className={styles.section} aria-label="Lobby">
            {(gamesAccess === "yes" || gamesAccess === "down") && (
              <NavLink
                to="/games"
                className={({ isActive }) =>
                  `${styles.navItem} ${isActive ? styles.navItemActive : ""}`
                }
              >
                <span className={styles.navIcon} aria-hidden="true">
                  <Spade size={18} />
                </span>
                <span className={styles.navLabel}>
                  <span className={styles.navName}>Games</span>
                </span>
                {tableInvitations.length > 0 && (
                  <Badge variant="attention" pop>
                    <span className="sr-only">Invitations to play: </span>
                    {tableInvitations.length}
                  </Badge>
                )}
              </NavLink>
            )}
            <NavLink
              to="/friends"
              className={({ isActive }) =>
                `${styles.navItem} ${isActive ? styles.navItemActive : ""}`
              }
            >
              <span className={styles.navIcon} aria-hidden="true">
                <Users size={18} />
              </span>
              <span className={styles.navLabel}>
                <span className={styles.navName}>Friends</span>
              </span>
              {incomingRequests.length > 0 ? (
                <Badge variant="attention" pop>
                  {incomingRequests.length}
                </Badge>
              ) : (
                friends.length > 0 && (
                  <span className={styles.count}>{friends.length}</span>
                )
              )}
            </NavLink>
            <NavLink
              to="/community"
              className={({ isActive }) =>
                `${styles.navItem} ${isActive ? styles.navItemActive : ""}`
              }
            >
              <span className={styles.navIcon} aria-hidden="true">
                <Megaphone size={18} />
              </span>
              <span className={styles.navLabel}>
                <span className={styles.navName}>Community</span>
              </span>
              {unreadUpdates > 0 && (
                <Badge variant="attention" pop>
                  <span className="sr-only">New updates: </span>
                  {unreadUpdates > 9 ? "9+" : unreadUpdates}
                </Badge>
              )}
            </NavLink>
          </nav>

          {/* Pending Invitations */}
          {showInvites && (
            <section
              className={styles.section}
              aria-labelledby="sidebar-invites"
            >
              <div className={styles.sectionLabel}>
                <span className={styles.sectionLabelText} id="sidebar-invites">
                  <Bell size={13} aria-hidden="true" />
                  Invites
                </span>
                <Badge variant="attention" pop>
                  {invitations.length}
                </Badge>
              </div>

              {invitations.map((inv, i) => (
                <div key={inv.id} className={styles.invite} style={stagger(i)}>
                  <div>
                    <div className={styles.inviteName}>
                      {inv.room_name || "Private Room"}
                    </div>
                    <div className={styles.inviteFrom}>
                      from @{inv.inviter_name || "someone"}
                    </div>
                  </div>
                  <div className={styles.inviteActions}>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<X size={12} />}
                      isLoading={invites.isBusy(inv, "decline")}
                      disabled={invites.isBusy(inv, "accept")}
                      onClick={() => invites.decline(inv)}
                    >
                      Decline
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Check size={12} />}
                      isLoading={invites.isBusy(inv, "accept")}
                      disabled={invites.isBusy(inv, "decline")}
                      onClick={() => invites.accept(inv)}
                    >
                      Join
                    </Button>
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* Room List */}
          <section className={styles.section} aria-labelledby="sidebar-rooms">
            <div className={styles.sectionLabel}>
              <span id="sidebar-rooms">Active rooms</span>
              {rooms.length > 0 && (
                <span className={styles.count}>{rooms.length}</span>
              )}
            </div>

            {showSkeleton && (
              <div aria-busy="true" aria-label="Loading rooms">
                {[0, 1, 2].map((i) => (
                  <div key={i} className={styles.skeletonRow}>
                    <Skeleton
                      width={32}
                      height={32}
                      radius="var(--radius-lg)"
                    />
                    <div className={styles.skeletonText}>
                      <Skeleton width={`${70 - i * 12}%`} height={10} />
                      <Skeleton width="36%" height={8} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {rooms.length === 0 && hasLoadedRooms && (
              <EmptyState
                compact
                icon={<Tv size={20} />}
                title="No rooms are live"
                description="Start one and invite your friends."
                action={
                  <Button
                    size="sm"
                    icon={<Plus size={14} />}
                    onClick={() => setIsCreateOpen(true)}
                  >
                    Create room
                  </Button>
                }
              />
            )}

            {orderedRooms.map((room, i) => {
              const isCurrent = activeRoom?.id === room.id;
              const memberCount = room.members?.length ?? 0;
              const streaming = isStreaming(room);
              const here = viewersOf(room);

              return (
                <NavLink
                  key={room.id}
                  to={`/room/${room.id}`}
                  title={room.name}
                  style={stagger(i + 1)}
                  className={({ isActive }) =>
                    `${styles.navItem} ${styles.roomItem} ${isActive || isCurrent ? styles.navItemActive : ""}`
                  }
                >
                  <Avatar username={room.name} size="sm" shape="square" />
                  <span className={styles.navLabel}>
                    <span className={styles.navName}>{room.name}</span>
                    <span className={styles.navMeta}>
                      {streaming ? (
                        <span className={styles.streamingMeta}>
                          <Radio size={12} aria-hidden="true" />
                          {here} watching
                        </span>
                      ) : here > 0 ? (
                        <>
                          <span className={styles.liveDot} aria-hidden="true" />
                          {here} here now
                        </>
                      ) : memberCount > 0 ? (
                        <>
                          {memberCount}{" "}
                          {memberCount === 1 ? "member" : "members"}
                        </>
                      ) : (
                        "No one here yet"
                      )}
                      {room.is_private && (
                        <Lock size={11} aria-label="Private" />
                      )}
                    </span>
                  </span>
                </NavLink>
              );
            })}
          </section>
        </div>

        <UserTray />
      </aside>

      <CreateRoomModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
      />
    </>
  );
};
