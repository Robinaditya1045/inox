import React from "react";
import { AlertCircle, Film, Layers, Pause, Play } from "lucide-react";
import { Spinner } from "../common/Spinner";
import styles from "./WatchPartyPlayer.module.css";

interface PlayerCenterOverlayProps {
  hasMedia: boolean;
  loadError: string | null;
  isBuffering: boolean;
  isPlaying: boolean;
  isLive: boolean;
  canControl: boolean;
  onPlayClick: () => void;
  onOpenLibrary?: () => void;
}

/**
 * What sits over the middle of the video: one state at a time, error first --
 * nothing chosen yet, a load error, buffering, or a way to start playback.
 */
export const PlayerCenterOverlay: React.FC<PlayerCenterOverlayProps> = ({
  hasMedia,
  loadError,
  isBuffering,
  isPlaying,
  isLive,
  canControl,
  onPlayClick,
  onOpenLibrary,
}) => {
  if (!hasMedia) {
    return (
      <div className={styles.emptyState}>
        <span className={styles.emptyIcon} aria-hidden="true">
          <Film size={26} />
        </span>
        <p className={styles.emptyTitle}>Nothing is playing yet</p>
        <p className={styles.emptyBody}>
          {canControl && onOpenLibrary
            ? "Pick something from the library to start the party."
            : "The host will pick something to watch."}
        </p>
        {canControl && onOpenLibrary && (
          <button
            type="button"
            className={styles.emptyBtn}
            onClick={onOpenLibrary}
          >
            <Layers size={15} aria-hidden="true" /> Open Library
          </button>
        )}
      </div>
    );
  }
  if (loadError) {
    return (
      <div role="status" aria-live="polite" className={styles.loadError}>
        <AlertCircle size={14} aria-hidden="true" />
        <span>{loadError}</span>
      </div>
    );
  }
  if (isBuffering && isPlaying) {
    return (
      <div
        className={styles.centerOverlay}
        role="status"
        aria-label="Buffering"
      >
        <span className={styles.bufferRing}>
          <Spinner size={34} color="var(--color-on-media)" label={null} />
        </span>
      </div>
    );
  }
  if (isPlaying) return null;
  if (canControl || isLive) {
    return (
      <button
        type="button"
        className={styles.bigPlay}
        onClick={onPlayClick}
        aria-label="Play Video"
        tabIndex={-1}
      >
        <Play size={30} fill="currentColor" aria-hidden="true" />
      </button>
    );
  }
  return (
    <div className={styles.centerOverlay}>
      <span className={styles.pausedPill}>
        <Pause size={13} fill="currentColor" aria-hidden="true" />
        Paused by the host
      </span>
    </div>
  );
};
