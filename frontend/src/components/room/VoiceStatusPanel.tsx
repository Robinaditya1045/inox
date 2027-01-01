import React from "react";
import { useRTC } from "../../hooks/useRTC";
import { usePermissions } from "../../hooks/usePermissions";
import { Button } from "../common/Button";
import { IconButton } from "../common/IconButton";
import { Spinner } from "../common/Spinner";
import {
  Signal,
  AlertTriangle,
  Radio,
  Lock,
  ScreenShare,
  ScreenShareOff,
  PhoneOff,
  Square,
  Video,
  VideoOff,
} from "lucide-react";
import styles from "./VoiceStatusPanel.module.css";

interface VoiceStatusPanelProps {
  roomId: string | undefined;
  roomName?: string;
  channelName?: string;
}

/**
 * Voice connection state, pinned to the foot of the channel sidebar above the user tray.
 * Deliberately NOT in a bar under the player: leaving a call must always be the same pixel
 * whether the user is looking at chat, the member list or the watch party.
 */
export const VoiceStatusPanel: React.FC<VoiceStatusPanelProps> = ({
  roomId,
  roomName,
  channelName = "voice",
}) => {
  const {
    connectionState,
    peers,
    isCameraOn,
    isScreenSharing,
    connectAudio,
    disconnectAudio,
    toggleCamera,
    toggleScreenShare,
  } = useRTC(roomId);

  const permissions = usePermissions();

  if (!permissions.can_stream_audio) {
    return (
      <div className={styles.panel}>
        <div className={styles.restricted}>
          <Lock size={14} aria-hidden="true" />
          <span>Voice restricted</span>
        </div>
      </div>
    );
  }

  if (connectionState === "connecting") {
    return (
      <div className={styles.panel}>
        <div
          key="connecting"
          className={`${styles.stateView} ${styles.pending}`}
          role="status"
          aria-live="polite"
        >
          <Spinner size={12} color="currentColor" label={null} />
          <span>Connecting to voice…</span>
        </div>
      </div>
    );
  }

  if (connectionState === "disconnected") {
    return (
      <div className={styles.join}>
        {/* Steel once there is a call to join; a quiet offer while there isn't */}
        <Button
          variant={peers.length > 0 ? "primary" : "secondary"}
          fullWidth
          icon={<Radio size={15} />}
          onClick={connectAudio}
          aria-label="Join voice channel"
        >
          Join voice
        </Button>
      </div>
    );
  }

  const hasFailed = connectionState === "failed";
  const showMediaActions =
    !hasFailed &&
    (permissions.can_stream_video || permissions.can_share_screen);

  return (
    <div className={styles.panel}>
      <div key={connectionState} className={styles.stateView}>
        <div className={styles.statusRow}>
          <span
            className={`${styles.signal} ${hasFailed ? styles.signalDanger : ""}`}
            aria-hidden="true"
          >
            {hasFailed ? <AlertTriangle size={18} /> : <Signal size={18} />}
          </span>

          <div className={styles.statusText} role="status">
            <span
              className={`${styles.statusTitle} ${hasFailed ? styles.statusTitleDanger : ""}`}
            >
              {hasFailed ? "Voice disconnected" : "Voice connected"}
            </span>
            <span className={styles.statusSub}>
              {hasFailed
                ? "Connection failed"
                : `${channelName}${roomName ? ` / ${roomName}` : ""}`}
            </span>
          </div>

          <IconButton
            label="Disconnect from voice"
            tooltip="Disconnect"
            variant="danger"
            onClick={disconnectAudio}
          >
            <PhoneOff size={17} />
          </IconButton>
        </div>

        {/* Camera and screen get a row of their own: beside the status text
            they would leave it no room to say "Voice connected". */}
        {showMediaActions && (
          <div className={styles.mediaActions}>
            {permissions.can_stream_video && (
              <IconButton
                label={isCameraOn ? "Turn off camera" : "Turn on camera"}
                isActive={isCameraOn}
                onClick={toggleCamera}
                aria-pressed={isCameraOn}
                className={styles.mediaAction}
              >
                {isCameraOn ? <Video size={17} /> : <VideoOff size={17} />}
              </IconButton>
            )}
            {permissions.can_share_screen && (
              <IconButton
                label={isScreenSharing ? "Stop screen sharing" : "Share screen"}
                isActive={isScreenSharing}
                onClick={toggleScreenShare}
                aria-pressed={isScreenSharing}
                className={styles.mediaAction}
              >
                {isScreenSharing ? (
                  <ScreenShareOff size={17} />
                ) : (
                  <ScreenShare size={17} />
                )}
              </IconButton>
            )}
          </div>
        )}

        {hasFailed && (
          <Button
            size="sm"
            fullWidth
            icon={<Radio size={14} />}
            onClick={connectAudio}
          >
            Reconnect
          </Button>
        )}

        {isScreenSharing && !hasFailed && (
          <Button
            size="sm"
            variant="danger"
            fullWidth
            icon={<Square size={13} />}
            onClick={toggleScreenShare}
          >
            Stop sharing screen
          </Button>
        )}
      </div>
    </div>
  );
};
