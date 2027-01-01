import React, { type CSSProperties, useState } from "react";
import { Link } from "react-router-dom";
import { Film, Lock, Play, Radio } from "lucide-react";
import type { Room } from "../../types/room";
import type { MediaPreview } from "../../utils/roomActivity";
import { viewersOf } from "../../utils/roomActivity";
import { hueFor } from "../../utils/avatarHue";
import { stagger } from "../../utils/motion";
import { PlayingBars } from "../common/PlayingBars";
import styles from "./StreamingRoomCard.module.css";

interface StreamingRoomCardProps {
  room: Room;
  preview: MediaPreview;
  index: number;
  /** The only thing on: the picture and its details sit side by side, larger */
  featured?: boolean;
}

/** Lobby card for a room that is playing something right now. */
export const StreamingRoomCard: React.FC<StreamingRoomCardProps> = ({
  room,
  preview,
  index,
  featured = false,
}) => {
  // Artwork that fails to load falls back to the placeholder, not a broken image.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage =
    !!preview.thumbnailUrl && failedSrc !== preview.thumbnailUrl;
  const viewers = viewersOf(room);

  return (
    <Link
      to={`/room/${room.id}`}
      className={`${styles.card} ${featured ? styles.featured : ""}`}
      style={
        { ...stagger(index), "--room-hue": hueFor(room.name) } as CSSProperties
      }
      aria-label={`Join ${room.name}, ${preview.isLive ? "live" : "now playing"}: ${preview.title}, ${viewers} watching`}
    >
      <div className={styles.preview}>
        {showImage ? (
          <img
            className={styles.image}
            src={preview.thumbnailUrl}
            alt=""
            width={640}
            height={360}
            loading="lazy"
            decoding="async"
            onError={() => setFailedSrc(preview.thumbnailUrl ?? null)}
          />
        ) : (
          <div className={styles.placeholder} aria-hidden="true">
            <span className={styles.placeholderIcon}>
              {preview.isLive ? <Radio size={32} /> : <Film size={32} />}
            </span>
          </div>
        )}

        <span className={styles.playHint} aria-hidden="true">
          <Play size={20} fill="currentColor" />
        </span>
      </div>

      <div className={styles.body}>
        <span className={styles.mediaTitle} title={preview.title}>
          {preview.title}
        </span>
        <span className={styles.roomLine}>
          <span className={styles.roomName}>{room.name}</span>
          {room.is_private && <Lock size={12} aria-label="Private" />}
        </span>
        <span className={styles.status} aria-hidden="true">
          {preview.isLive ? (
            <span className={styles.live}>Live</span>
          ) : (
            <PlayingBars />
          )}
          {viewers} watching
        </span>
      </div>
    </Link>
  );
};
