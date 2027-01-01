import React, { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { usePresence } from "../../hooks/usePresence";
import { useAuth } from "../../hooks/useAuth";
import { useKnownAvatars } from "../../hooks/useKnownAvatars";
import type { RoomRole } from "../../types/room";
import {
  Shield,
  UserMinus,
  Crown,
  ShieldAlert,
  UserCheck,
  MoreVertical,
  UserPlus,
  Check,
  AlertCircle,
  MicOff,
  PhoneCall,
  ScreenShare,
  Video,
  Volume2,
} from "lucide-react";
import { useRoom } from "../../hooks/useRoom";
import { useRTC } from "../../hooks/useRTC";
import { Avatar } from "../common/Avatar";
import { Button } from "../common/Button";
import { IconButton } from "../common/IconButton";
import { Spinner } from "../common/Spinner";
import { stagger } from "../../utils/motion";
import menuStyles from "../common/Menu.module.css";
import styles from "./MemberList.module.css";

const ROLE_LABEL: Record<RoomRole, string> = {
  owner: "Owner",
  moderator: "Moderator",
  member: "Member",
  guest: "Guest",
};

export const MemberList: React.FC = () => {
  const { members, isLoadingMembers, kickMember, updateRole, canModerate } =
    usePresence();
  const { user } = useAuth();
  const avatarOf = useKnownAvatars();
  const { permissions, inviteUser, activeRoom } = useRoom();
  const isTable = activeRoom?.kind === "game";
  const {
    peers: voicePeers,
    speakingIds,
    connectionState,
    invitedToVoice,
    inviteToVoice,
  } = useRTC(activeRoom?.id);
  // Inviting someone is asking them to join you, so it takes being in the call.
  const canInviteToVoice = connectionState === "connected";

  const [inviteUsername, setInviteUsername] = useState("");
  const [isInviting, setIsInviting] = useState(false);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [openMenuFor, setOpenMenuFor] = useState<string | null>(null);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteUsername.trim()) return;
    setIsInviting(true);
    setInviteError(null);
    setInviteSuccess(null);
    try {
      await inviteUser(inviteUsername.trim());
      setInviteSuccess(`Invited @${inviteUsername.trim()}`);
      setInviteUsername("");
      setTimeout(() => setInviteSuccess(null), 4000);
    } catch (err) {
      setInviteError(
        err instanceof Error && err.message
          ? err.message
          : "Failed to invite user",
      );
    } finally {
      setIsInviting(false);
    }
  };

  const handleRoleChange = async (targetId: string, newRole: RoomRole) => {
    try {
      await updateRole(targetId, newRole);
    } catch {
      // Error handled in hook
    }
  };

  const handleKick = async (targetId: string) => {
    try {
      await kickMember(targetId);
    } catch {
      // Error handled in hook
    }
  };

  // Grouped the way a call-first client should read: who is in the call right
  // now, then who else is here, then members who are away, each by role. Voice
  // membership comes from the server's voice roster rather than from this
  // client's own peer connection, which knows nothing about people it has no
  // media for.
  const voiceState = new Map(voicePeers.map((peer) => [peer.userId, peer]));

  const inVoice = members.filter((m) => voiceState.has(m.user_id));
  const rest = members.filter((m) => !voiceState.has(m.user_id));
  const rank: Record<RoomRole, number> = {
    owner: 0,
    moderator: 1,
    member: 2,
    guest: 3,
  };
  const byRank = [...rest].sort(
    (a, b) =>
      rank[a.role] - rank[b.role] || a.username.localeCompare(b.username),
  );

  const groups = [
    { key: "voice", label: "In voice", members: inVoice },
    {
      key: "online",
      label: "Online",
      members: byRank.filter((m) => m.isOnline),
    },
    {
      key: "offline",
      label: "Offline",
      members: byRank.filter((m) => !m.isOnline),
    },
  ];

  return (
    <div className={styles.container}>
      {/* Invite Section for Private Rooms */}
      {(permissions?.can_invite_users || activeRoom?.is_private) && (
        <div className={styles.inviteSection}>
          <label className={styles.inviteHeader} htmlFor="member-invite-input">
            <UserPlus size={14} aria-hidden="true" />
            Invite to {isTable ? "table" : "room"}
          </label>
          <form onSubmit={handleInvite} className={styles.inviteForm}>
            <input
              id="member-invite-input"
              type="text"
              name="invite-username"
              placeholder="Username…"
              autoComplete="off"
              spellCheck={false}
              value={inviteUsername}
              onChange={(e) => setInviteUsername(e.target.value)}
              disabled={isInviting}
              className={styles.inviteInput}
            />
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              isLoading={isInviting}
              disabled={!inviteUsername.trim()}
            >
              Invite
            </Button>
          </form>
          <div aria-live="polite">
            {inviteSuccess && (
              <span
                className={`${styles.inviteFeedback} ${styles.inviteSuccess}`}
              >
                <Check size={12} aria-hidden="true" /> {inviteSuccess}
              </span>
            )}
            {inviteError && (
              <span
                className={`${styles.inviteFeedback} ${styles.inviteError}`}
              >
                <AlertCircle size={12} aria-hidden="true" /> {inviteError}
              </span>
            )}
          </div>
        </div>
      )}

      {isLoadingMembers && (
        <div className={styles.updating} role="status">
          <Spinner size={12} label={null} />
          Updating…
        </div>
      )}

      <div className={styles.list}>
        {groups.map((group) =>
          group.members.length === 0 ? null : (
            <section
              key={group.key}
              className={styles.group}
              aria-label={`${group.label}, ${group.members.length}`}
            >
              <div className={styles.groupLabel} aria-hidden="true">
                <span>{group.label}</span>
                <span>{group.members.length}</span>
              </div>
              {group.members.map((member, i) => {
                const isSelf = member.user_id === user?.id;
                const showAdminControls = !isSelf && canModerate(member);
                const voice = voiceState.get(member.user_id);
                // Only someone here who could actually speak: a guest without
                // voice access would be invited to a call they cannot join.
                const showVoiceInvite =
                  canInviteToVoice &&
                  !isSelf &&
                  !voice &&
                  member.isOnline &&
                  member.permissions?.can_stream_audio;
                const isInvited = invitedToVoice.has(member.user_id);
                const isSpeaking = speakingIds.has(member.user_id);
                const roleClass =
                  member.role === "owner"
                    ? styles.owner
                    : member.role === "moderator"
                      ? styles.moderator
                      : "";
                const presenceClass = member.isOnline
                  ? ""
                  : styles.offlineMember;

                return (
                  <div
                    key={member.user_id}
                    className={`${styles.memberItem} ${roleClass} ${presenceClass}`}
                    style={stagger(i)}
                  >
                    <span
                      className={
                        isSpeaking ? styles.speakingAvatar : styles.idleAvatar
                      }
                    >
                      <Avatar
                        username={member.username}
                        src={avatarOf(member.user_id)}
                        size="sm"
                        status={member.isOnline ? "online" : "offline"}
                      />
                    </span>

                    <div className={styles.memberDetails}>
                      <span className={styles.memberName}>
                        <span className={styles.nameText}>
                          {member.username}
                        </span>
                        {member.role === "owner" && (
                          <span className={styles.roleIcon}>
                            <Crown size={13} aria-label="Room owner" />
                          </span>
                        )}
                        {member.role === "moderator" && (
                          <span className={styles.roleIcon}>
                            <ShieldAlert size={13} aria-label="Moderator" />
                          </span>
                        )}
                        {isSelf && (
                          <span className={styles.selfLabel}>(you)</span>
                        )}
                        <span className={styles.stateIcons}>
                          {voice?.isMuted && (
                            <MicOff
                              size={12}
                              className={styles.muted}
                              aria-label="Muted"
                            />
                          )}
                          {isSpeaking && (
                            <Volume2
                              size={12}
                              className={styles.speaking}
                              aria-label="Speaking"
                            />
                          )}
                          {voice?.isCameraOn && (
                            <Video
                              size={12}
                              className={styles.sharing}
                              aria-label="Camera on"
                            />
                          )}
                          {voice?.isScreenSharing && (
                            <ScreenShare
                              size={12}
                              className={styles.sharing}
                              aria-label="Sharing screen"
                            />
                          )}
                        </span>
                      </span>
                      <span className={styles.roleText}>
                        {ROLE_LABEL[member.role]}
                        {!member.isOnline && (
                          <span className="sr-only">, offline</span>
                        )}
                      </span>
                    </div>

                    {showVoiceInvite && (
                      <IconButton
                        label={
                          isInvited
                            ? `Invited ${member.username} to voice`
                            : `Invite ${member.username} to voice`
                        }
                        tooltip={isInvited ? "Invite sent" : "Invite to voice"}
                        variant="ghost"
                        size="sm"
                        disabled={isInvited}
                        className={styles.voiceInvite}
                        data-sent={isInvited || undefined}
                        onClick={() => inviteToVoice(member.user_id)}
                      >
                        {isInvited ? (
                          <Check size={15} />
                        ) : (
                          <PhoneCall size={15} />
                        )}
                      </IconButton>
                    )}

                    {/* Moderation Actions Menu */}
                    {showAdminControls && (
                      <DropdownMenu.Root
                        onOpenChange={(open) =>
                          setOpenMenuFor(open ? member.user_id : null)
                        }
                      >
                        <span
                          className={styles.actionSlot}
                          data-open={
                            openMenuFor === member.user_id || undefined
                          }
                        >
                          <DropdownMenu.Trigger asChild>
                            <IconButton
                              label={`Manage ${member.username}`}
                              size="sm"
                              tooltip={false}
                            >
                              <MoreVertical size={16} />
                            </IconButton>
                          </DropdownMenu.Trigger>
                        </span>

                        <DropdownMenu.Portal>
                          <DropdownMenu.Content
                            className={menuStyles.content}
                            sideOffset={4}
                            align="end"
                          >
                            <DropdownMenu.Label className={menuStyles.label}>
                              Change role
                            </DropdownMenu.Label>

                            <DropdownMenu.Item
                              className={menuStyles.item}
                              onSelect={() =>
                                handleRoleChange(member.user_id, "moderator")
                              }
                            >
                              <span className={menuStyles.itemIcon}>
                                <ShieldAlert size={15} />
                              </span>
                              <span className={menuStyles.itemLabel}>
                                Promote to mod
                              </span>
                              {member.role === "moderator" && (
                                <span className={menuStyles.itemCheck}>
                                  <Check size={14} />
                                </span>
                              )}
                            </DropdownMenu.Item>

                            <DropdownMenu.Item
                              className={menuStyles.item}
                              onSelect={() =>
                                handleRoleChange(member.user_id, "member")
                              }
                            >
                              <span className={menuStyles.itemIcon}>
                                <UserCheck size={15} />
                              </span>
                              <span className={menuStyles.itemLabel}>
                                Set as member
                              </span>
                              {member.role === "member" && (
                                <span className={menuStyles.itemCheck}>
                                  <Check size={14} />
                                </span>
                              )}
                            </DropdownMenu.Item>

                            <DropdownMenu.Item
                              className={menuStyles.item}
                              onSelect={() =>
                                handleRoleChange(member.user_id, "guest")
                              }
                            >
                              <span className={menuStyles.itemIcon}>
                                <Shield size={15} />
                              </span>
                              <span className={menuStyles.itemLabel}>
                                Demote to guest
                              </span>
                              {member.role === "guest" && (
                                <span className={menuStyles.itemCheck}>
                                  <Check size={14} />
                                </span>
                              )}
                            </DropdownMenu.Item>

                            <DropdownMenu.Separator
                              className={menuStyles.separator}
                            />

                            <DropdownMenu.Item
                              className={`${menuStyles.item} ${menuStyles.danger}`}
                              onSelect={() => handleKick(member.user_id)}
                            >
                              <span className={menuStyles.itemIcon}>
                                <UserMinus size={15} />
                              </span>
                              <span className={menuStyles.itemLabel}>
                                Kick from {isTable ? "table" : "room"}
                              </span>
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Root>
                    )}
                  </div>
                );
              })}
            </section>
          ),
        )}
      </div>
    </div>
  );
};
