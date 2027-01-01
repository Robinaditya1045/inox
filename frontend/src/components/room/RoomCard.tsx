import React, { type CSSProperties, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Lock } from "lucide-react";
import type { Room } from "../../types/room";
import type { MediaPreview } from "../../utils/roomActivity";
import { viewersOf } from "../../utils/roomActivity";
import { hueFor } from "../../utils/avatarHue";
import { roomInitials } from "../../utils/roomInitials";
import { stagger } from "../../utils/motion";
import styles from "./RoomCard.module.css";

interface RoomCardProps {
  room: Room;
  /** What the room was left on. Only library videos have artwork to show. */
  preview: MediaPreview;
  index: number;
}

/** Lobby card for a room that is open but has nothing playing. */
export const RoomCard: React.FC<RoomCardProps> = ({ room, preview, index }) => {
  // Artwork that fails to load falls back to the monogram, not a broken image.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const artwork =
    preview.thumbnailUrl && failedSrc !== preview.thumbnailUrl
      ? preview.thumbnailUrl
      : null;
  const memberCount = room.members?.length ?? 0;
  const here = viewersOf(room);

  return (
    <Link
      to={`/room/${room.id}`}
      className={styles.card}
      style={
        { ...stagger(index), "--room-hue": hueFor(room.name) } as CSSProperties
      }
      aria-label={`Join ${room.name}`}
    >
      <span className={styles.art} aria-hidden="true">
        {artwork ? (
          <img
            src={artwork}
            alt=""
            width={320}
            height={180}
            loading="lazy"
            decoding="async"
            onError={() => setFailedSrc(artwork)}
          />
        ) : (
          roomInitials(room.name)
        )}
      </span>

      <span className={styles.text}>
        <span className={styles.name}>
          <span className={styles.nameText}>{room.name}</span>
          {room.is_private && <Lock size={13} aria-label="Private" />}
        </span>
        <span className={here > 0 ? styles.here : styles.meta}>
          {here > 0
            ? `${here} here now`
            : memberCount > 0
              ? `${memberCount} ${memberCount === 1 ? "member" : "members"}`
              : "No one here yet"}
        </span>
        {artwork && (
          <span className={styles.meta} title={preview.title}>
            Left on {preview.title}
          </span>
        )}
      </span>

      <ArrowRight size={17} className={styles.arrow} aria-hidden="true" />
    </Link>
  );
};
