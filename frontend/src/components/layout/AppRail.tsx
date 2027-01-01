import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useRoom } from "../../hooks/useRoom";
import { useFriends } from "../../hooks/useFriends";
import { useAuth } from "../../hooks/useAuth";
import { useCommunityUnread } from "../../hooks/useCommunityUnread";
import { useGamesAccess } from "../../hooks/useGamesAccess";
import { useInvitationsByKind } from "../../hooks/useInvitationsByKind";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { Megaphone, Plus, Spade, Users } from "lucide-react";
import { Tooltip } from "../common/Tooltip";
import { Avatar } from "../common/Avatar";
import { Logo } from "../common/Logo";
import { CreateRoomModal } from "../room/CreateRoomModal";
import { SettingsShell } from "../profile/SettingsShell";
import { stagger } from "../../utils/motion";
import { roomInitials } from "../../utils/roomInitials";
import styles from "./AppRail.module.css";

interface AppRailProps {
  /** In a room on tablet, the room sidebar already carries the user tray */
  variant?: "home" | "room";
}

export const AppRail: React.FC<AppRailProps> = ({ variant = "home" }) => {
  const { rooms } = useRoom();
  const { rooms: invitations, tables: tableInvitations } =
    useInvitationsByKind();
  const gamesAccess = useGamesAccess();
  const showGames = gamesAccess === "yes" || gamesAccess === "down";
  const { incomingRequests } = useFriends();
  const { user } = useAuth();
  const unreadUpdates = useCommunityUnread();
  const location = useLocation();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const isHome = location.pathname === "/";
  const isFriends = location.pathname === "/friends";
  const isCommunity = location.pathname === "/community";
  const isGames = location.pathname.startsWith("/games");
  const hasPendingInvites = invitations.length > 0;
  const hasFriendRequests = incomingRequests.length > 0;

  // The rail scrolls when there are many rooms, sideways on a phone. Keep the
  // one you are in in view.
  const isBottomBar = useMediaQuery("(max-width: 767px)");
  const railRef = useRef<HTMLElement>(null);
  useEffect(() => {
    railRef.current
      ?.querySelector("[data-active]")
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [location.pathname, rooms.length, isBottomBar]);

  // Labels open to the right, like a server list. (Touch devices never show
  // tooltips, so the phone's bottom bar is unaffected.)
  const side = "right" as const;
  let slotIndex = 0;

  return (
    <>
      <nav
        ref={railRef}
        className={styles.rail}
        data-variant={variant}
        aria-label="Main navigation"
      >
        {/* Lobby */}
        <div
          className={styles.slot}
          data-active={isHome || undefined}
          style={stagger(slotIndex++)}
        >
          <span className={styles.marker} aria-hidden="true" />
          <Tooltip content="Lobby" side={side}>
            <NavLink
              to="/"
              end
              className={`${styles.item} ${styles.itemHome}`}
              aria-label="Lobby"
            >
              <Logo size={36} />
              {hasPendingInvites && (
                <span
                  className={styles.badge}
                  aria-label={`${invitations.length} pending invitations`}
                >
                  {invitations.length}
                </span>
              )}
            </NavLink>
          </Tooltip>
        </div>

        {/* Games — only for people who can play them */}
        {showGames && (
          <div
            className={styles.slot}
            data-active={isGames || undefined}
            style={stagger(slotIndex++)}
          >
            <span className={styles.marker} aria-hidden="true" />
            <Tooltip content="Games" side={side}>
              <NavLink to="/games" className={styles.item} aria-label="Games">
                <Spade size={20} />
                {tableInvitations.length > 0 && (
                  <span
                    className={styles.badge}
                    aria-label={`${tableInvitations.length} invitations to play`}
                  >
                    {tableInvitations.length}
                  </span>
                )}
              </NavLink>
            </Tooltip>
          </div>
        )}

        {/* Friends: a lobby-level destination, so it sits above the room list */}
        <div
          className={styles.slot}
          data-active={isFriends || undefined}
          style={stagger(slotIndex++)}
        >
          <span className={styles.marker} aria-hidden="true" />
          <Tooltip content="Friends" side={side}>
            <NavLink to="/friends" className={styles.item} aria-label="Friends">
              <Users size={20} />
              {hasFriendRequests && (
                <span
                  className={styles.badge}
                  aria-label={`${incomingRequests.length} pending friend requests`}
                >
                  {incomingRequests.length}
                </span>
              )}
            </NavLink>
          </Tooltip>
        </div>

        {/* Community — platform updates */}
        <div
          className={styles.slot}
          data-active={isCommunity || undefined}
          style={stagger(slotIndex++)}
        >
          <span className={styles.marker} aria-hidden="true" />
          <Tooltip content="Community" side={side}>
            <NavLink
              to="/community"
              className={styles.item}
              aria-label="Community"
            >
              <Megaphone size={20} />
              {unreadUpdates > 0 && (
                <span
                  className={styles.badge}
                  aria-label={`${unreadUpdates} new updates`}
                >
                  {unreadUpdates > 9 ? "9+" : unreadUpdates}
                </span>
              )}
            </NavLink>
          </Tooltip>
        </div>

        <div className={styles.divider} aria-hidden="true" />

        {/* One monogram per room */}
        {rooms.map((room) => {
          const isActive = location.pathname === `/room/${room.id}`;
          return (
            <div
              className={styles.slot}
              key={room.id}
              data-active={isActive || undefined}
              style={stagger(slotIndex++)}
            >
              <span className={styles.marker} aria-hidden="true" />
              <Tooltip content={room.name} side={side}>
                <NavLink
                  to={`/room/${room.id}`}
                  className={`${styles.item} ${styles.itemRoom}`}
                  aria-label={room.name}
                >
                  {roomInitials(room.name)}
                </NavLink>
              </Tooltip>
            </div>
          );
        })}

        {/* Create a room — lives in the rail so it is reachable from inside a room too */}
        <div className={styles.slot} style={stagger(slotIndex++)}>
          <Tooltip content="Create a room" side={side}>
            <button
              type="button"
              className={`${styles.item} ${styles.itemCreate}`}
              aria-label="Create a room"
              onClick={() => setIsCreateOpen(true)}
            >
              <Plus size={20} />
            </button>
          </Tooltip>
        </div>

        <div className={styles.spacer} />

        {/* Profile & settings — only where no sidebar shows the user tray */}
        <div className={`${styles.slot} ${styles.compactOnly}`}>
          <Tooltip content="Profile & settings" side={side}>
            <button
              type="button"
              className={`${styles.item} ${styles.itemYou}`}
              aria-label="Profile and settings"
              onClick={() => setIsSettingsOpen(true)}
            >
              <Avatar
                src={user?.avatar_url}
                username={user?.username || "U"}
                size="md"
                status="online"
              />
            </button>
          </Tooltip>
        </div>
      </nav>

      <CreateRoomModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
      />
      <SettingsShell
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
      />
    </>
  );
};
