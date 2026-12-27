import React from "react";
import type { VoicePeer } from "../../types/rtc";
import type { CornerPair } from "../../utils/cornerCameras";
import { CameraVideo } from "./CameraVideo";
import styles from "./CornerCameras.module.css";

interface CornerCamerasProps extends CornerPair {
  speakingIds: ReadonlySet<string>;
}

/**
 * Up to two cameras as circles in the bottom corners of a full-screen picture.
 * They sit over the picture without taking clicks, so play/pause still works
 * through them. The parent can raise them clear of its own controls by setting
 * --corner-camera-bottom.
 */
export const CornerCameras: React.FC<CornerCamerasProps> = ({
  left,
  right,
  speakingIds,
}) => {
  const circle = (peer: VoicePeer | null, side: string) =>
    peer?.cameraStream && (
      <div
        key={peer.userId}
        role="img"
        aria-label={peer.isLocal ? "Your camera" : `${peer.username}'s camera`}
        className={[
          styles.circle,
          side,
          speakingIds.has(peer.userId) ? styles.speaking : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <CameraVideo stream={peer.cameraStream} isLocal={peer.isLocal} />
      </div>
    );

  return (
    <>
      {circle(left, styles.left)}
      {circle(right, styles.right)}
    </>
  );
};
