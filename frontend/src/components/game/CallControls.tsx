import React from "react";
import {
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RotateCcw,
  Video,
  VideoOff,
} from "lucide-react";
import { usePermissions } from "../../hooks/usePermissions";
import { useRTC } from "../../hooks/useRTC";
import { Button } from "../common/Button";
import { IconButton } from "../common/IconButton";
import { Spinner } from "../common/Spinner";
import styles from "./CallControls.module.css";

/** The table's voice call. Nobody shares a screen here: it would show their cards. */
export const CallControls: React.FC = () => {
  const {
    connectionState,
    peers,
    isAudioMuted,
    isDeafened,
    isCameraOn,
    connectAudio,
    disconnectAudio,
    toggleMute,
    toggleDeafen,
    toggleCamera,
  } = useRTC();
  const permissions = usePermissions();
  if (!permissions.can_stream_audio) return null;

  if (connectionState === "connecting") {
    return (
      <span className={styles.connecting} role="status">
        <Spinner size={14} color="currentColor" label={null} />
        <span className={styles.label}>Joining voice…</span>
      </span>
    );
  }
  if (connectionState === "disconnected") {
    return (
      <Button
        size="sm"
        variant={peers.length > 0 ? "primary" : "secondary"}
        icon={<Phone size={14} />}
        aria-label="Join voice"
        onClick={() => void connectAudio()}
      >
        <span className={styles.label}>Join voice</span>
      </Button>
    );
  }

  const hangUp = (
    <IconButton
      label="Leave voice"
      tooltipSide="bottom"
      variant="danger"
      onClick={disconnectAudio}
    >
      <PhoneOff size={18} />
    </IconButton>
  );
  if (connectionState === "failed") {
    return (
      <span className={styles.call}>
        <Button
          size="sm"
          variant="danger"
          icon={<RotateCcw size={14} />}
          aria-label="Reconnect voice"
          onClick={() => void connectAudio()}
        >
          <span className={styles.label}>Reconnect voice</span>
        </Button>
        {hangUp}
      </span>
    );
  }
  return (
    <span className={styles.call} role="group" aria-label="Voice call">
      <IconButton
        label={isAudioMuted ? "Unmute microphone" : "Mute microphone"}
        tooltip={isAudioMuted ? "Unmute" : "Mute"}
        tooltipSide="bottom"
        isActive={isAudioMuted}
        activeTone="danger"
        aria-pressed={isAudioMuted}
        onClick={toggleMute}
      >
        {isAudioMuted ? <MicOff size={18} /> : <Mic size={18} />}
      </IconButton>
      {permissions.can_stream_video && (
        <IconButton
          label={isCameraOn ? "Turn off camera" : "Turn on camera"}
          tooltipSide="bottom"
          isActive={isCameraOn}
          aria-pressed={isCameraOn}
          onClick={() => void toggleCamera()}
        >
          {isCameraOn ? <Video size={18} /> : <VideoOff size={18} />}
        </IconButton>
      )}
      <IconButton
        label={isDeafened ? "Undeafen" : "Deafen"}
        tooltipSide="bottom"
        isActive={isDeafened}
        activeTone="danger"
        aria-pressed={isDeafened}
        className={styles.roomy}
        onClick={toggleDeafen}
      >
        {isDeafened ? <HeadphoneOff size={18} /> : <Headphones size={18} />}
      </IconButton>
      {hangUp}
    </span>
  );
};
