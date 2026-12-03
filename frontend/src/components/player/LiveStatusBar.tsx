import React from "react";
import { AlertCircle, Radio } from "lucide-react";
import type { WSLiveStatusPayload } from "../../types/ws";
import styles from "./WatchPartyPlayer.module.css";

interface LiveStatusBarProps {
  /** Seconds this player is behind where it means to be. */
  behindEdge: number;
  liveStatus: WSLiveStatusPayload | null;
  leaderName: string | null;
  isLeader: boolean;
}

/**
 * The transport row of a live stream. There is no fixed timeline to scrub, so
 * it reports where the room is instead of offering a seek target.
 */
export const LiveStatusBar: React.FC<LiveStatusBarProps> = ({
  behindEdge,
  liveStatus,
  leaderName,
  isLeader,
}) => (
  <div className={styles.liveBar}>
    <span
      className={`${styles.livePill} ${behindEdge > 8 ? styles.livePillBehind : ""}`}
    >
      <Radio size={10} aria-hidden="true" />
      LIVE
    </span>
    {behindEdge > 1 && (
      <span className={styles.liveMeta}>
        behind by {behindEdge.toFixed(1)}s
      </span>
    )}
    {liveStatus && liveStatus.status !== "live" && (
      <span className={styles.liveNotice} role="status" aria-live="polite">
        <AlertCircle size={11} aria-hidden="true" />
        {liveStatus.message || "The broadcast was interrupted."}
      </span>
    )}
    {leaderName && (
      <span className={styles.liveLeader}>
        {isLeader ? "You are setting the pace" : `Following ${leaderName}`}
      </span>
    )}
  </div>
);
