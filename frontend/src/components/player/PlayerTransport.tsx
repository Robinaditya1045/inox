import React from "react";
import {
  Lock,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { SKIP_SECONDS } from "./playerOptions";
import styles from "./WatchPartyPlayer.module.css";

interface PlayerTransportProps {
  isLive: boolean;
  canControl: boolean;
  isPlaying: boolean;
  onPlayClick: () => void;
  /** Seconds to move by: negative rewinds. */
  onSkip: (delta: number) => void;
  isMuted: boolean;
  volume: number;
  onToggleMute: () => void;
  onVolumeChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

/** Play/pause, skip back and forward (on-demand only) and volume. */
export const PlayerTransport: React.FC<PlayerTransportProps> = ({
  isLive,
  canControl,
  isPlaying,
  onPlayClick,
  onSkip,
  isMuted,
  volume,
  onToggleMute,
  onVolumeChange,
}) => {
  // A live stream pauses for this viewer only, so anyone may; an on-demand
  // video pauses for the whole room.
  const canPress = canControl || isLive;
  const silent = isMuted || volume === 0;
  const volumePct = (isMuted ? 0 : volume) * 100;

  return (
    <>
      <button
        type="button"
        onClick={onPlayClick}
        disabled={!canPress}
        aria-label={isPlaying ? "Pause Video" : "Play Video"}
        title={
          !canPress
            ? "Only people who can control playback can do this"
            : undefined
        }
        className={`${styles.playBtn} ${canPress ? styles.playBtnCanControl : styles.playBtnDisabled}`}
      >
        {!canPress ? (
          <Lock size={15} aria-hidden="true" />
        ) : isPlaying ? (
          <Pause size={16} fill="currentColor" aria-hidden="true" />
        ) : (
          <Play
            size={16}
            fill="currentColor"
            className={styles.playGlyph}
            aria-hidden="true"
          />
        )}
      </button>

      {!isLive && canControl && (
        <>
          <button
            type="button"
            onClick={() => onSkip(-SKIP_SECONDS)}
            aria-label={`Rewind ${SKIP_SECONDS} seconds`}
            title={`Rewind ${SKIP_SECONDS}s (←)`}
            className={`${styles.iconBtn} ${styles.skipBtn}`}
          >
            <RotateCcw size={24} aria-hidden="true" />
            <span className={styles.skipLabel} aria-hidden="true">
              {SKIP_SECONDS}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onSkip(SKIP_SECONDS)}
            aria-label={`Forward ${SKIP_SECONDS} seconds`}
            title={`Forward ${SKIP_SECONDS}s (→)`}
            className={`${styles.iconBtn} ${styles.skipBtn}`}
          >
            <RotateCw size={24} aria-hidden="true" />
            <span className={styles.skipLabel} aria-hidden="true">
              {SKIP_SECONDS}
            </span>
          </button>
        </>
      )}

      <div className={styles.volume}>
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={silent ? "Unmute Audio" : "Mute Audio"}
          className={`${styles.iconBtn} ${silent ? styles.iconBtnDanger : ""}`}
        >
          {silent ? (
            <VolumeX size={18} aria-hidden="true" />
          ) : (
            <Volume2 size={18} aria-hidden="true" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step="0.05"
          value={isMuted ? 0 : volume}
          onChange={onVolumeChange}
          aria-label="Volume Slider"
          aria-valuetext={`${Math.round(volumePct)}%`}
          className={styles.volumeSlider}
          style={{ "--fill": `${volumePct}%` } as React.CSSProperties}
        />
      </div>
    </>
  );
};
