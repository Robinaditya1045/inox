import React from "react";
import { useVideoStream } from "../../hooks/useVideoStream";
import styles from "./CameraVideo.module.css";

/** Someone's camera, filling its positioned parent. Always muted: their voice
 *  comes from the microphone track, and a muted video is one the browser will
 *  start without a fresh click. Your own preview is mirrored, the way every
 *  call shows you to yourself. */
export const CameraVideo: React.FC<{
  stream: MediaStream;
  isLocal: boolean;
}> = ({ stream, isLocal }) => {
  const ref = useVideoStream(stream);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={`${styles.video} ${isLocal ? styles.mirrored : ""}`}
    />
  );
};
