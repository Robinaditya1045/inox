import React from "react";
import { useRTC } from "../../hooks/useRTC";
import { usePermissions } from "../../hooks/usePermissions";
import { Avatar } from "../common/Avatar";
import { Button } from "../common/Button";
import { IconButton } from "../common/IconButton";
import { CameraVideo } from "../rtc/CameraVideo";
import { MAX_CORNER_CAMERAS } from "../../utils/cornerCameras";
import { MicOff, Pin, PinOff, Video } from "lucide-react";
import styles from "./CameraPanel.module.css";

interface CameraPanelProps {
  /** People pinned to the full-screen corners */
  pinnedIds?: string[];
  /** Omit where nothing goes full screen */
  onTogglePin?: (userId: string) => void;
  /** People whose cameras are shown somewhere else on the page */
  exceptIds?: ReadonlySet<string>;
}

/**
 * Everyone's cameras, at the top of the side panel, so faces stay in view next
 * to the picture whichever tab is open under them. Renders nothing while no
 * camera is on.
 */
export const CameraPanel: React.FC<CameraPanelProps> = ({
  pinnedIds = [],
  onTogglePin,
  exceptIds,
}) => {
  const { peers, speakingIds, connectionState, connectAudio } = useRTC();
  const permissions = usePermissions();

  const cameras = peers.filter((peer) => peer.isCameraOn);
  if (cameras.length === 0) return null;

  // The roster reaches the whole room, but video only reaches people in the
  // call, so anyone else is offered the way in rather than blank tiles.
  const inCall =
    connectionState === "connected" || connectionState === "connecting";
  if (!inCall) {
    if (!permissions.can_stream_audio) return null;
    return (
      <section className={styles.prompt} aria-label="Cameras">
        <Video size={16} className={styles.promptIcon} aria-hidden="true" />
        <span className={styles.promptText}>
          {cameras.length === 1
            ? `${cameras[0].username}'s camera is on`
            : `${cameras.length} cameras are on`}
        </span>
        <Button size="sm" onClick={() => void connectAudio()}>
          Join voice
        </Button>
      </section>
    );
  }

  const shown = cameras.filter((peer) => !exceptIds?.has(peer.userId));
  if (shown.length === 0) return null;
  // With two or fewer, everyone gets a corner anyway.
  const canPin = onTogglePin && shown.length > MAX_CORNER_CAMERAS;

  return (
    <section
      className={styles.grid}
      data-count={shown.length > 2 ? "many" : shown.length}
      aria-label={`Cameras, ${shown.length}`}
    >
      {shown.map((peer) => {
        const isPinned = pinnedIds.includes(peer.userId);
        return (
          <div
            key={peer.userId}
            className={`${styles.tile} ${speakingIds.has(peer.userId) ? styles.speaking : ""}`}
          >
            {/* The avatar stands in until the first frames arrive */}
            {peer.cameraStream ? (
              <CameraVideo stream={peer.cameraStream} isLocal={peer.isLocal} />
            ) : (
              <Avatar username={peer.username} size="lg" />
            )}

            {canPin && (
              <IconButton
                label={
                  isPinned
                    ? `Unpin ${peer.username} from full screen`
                    : `Pin ${peer.username} to full screen`
                }
                tooltip={isPinned ? "Unpin" : "Show in full screen"}
                tooltipSide="bottom"
                size="sm"
                className={styles.pin}
                aria-pressed={isPinned}
                onClick={() => onTogglePin(peer.userId)}
              >
                {isPinned ? <PinOff size={14} /> : <Pin size={14} />}
              </IconButton>
            )}

            <span className={styles.nameplate}>
              {peer.isMuted && (
                <MicOff size={12} className={styles.muted} aria-label="Muted" />
              )}
              <span className={styles.name}>
                {peer.isLocal ? "You" : peer.username}
              </span>
            </span>
          </div>
        );
      })}
    </section>
  );
};
