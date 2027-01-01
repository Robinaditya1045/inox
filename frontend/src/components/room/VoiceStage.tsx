import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useRTC } from "../../hooks/useRTC";
import { usePermissions } from "../../hooks/usePermissions";
import { useVideoStream } from "../../hooks/useVideoStream";
import { useKnownAvatars } from "../../hooks/useKnownAvatars";
import { galleryTileWidth } from "../../utils/galleryLayout";
import { Avatar } from "../common/Avatar";
import { Tooltip } from "../common/Tooltip";
import { CameraVideo } from "../rtc/CameraVideo";
import type { VoicePeer } from "../../types/rtc";
import {
  CircleUserRound,
  Headphones,
  HeadphoneOff,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorUp,
  PhoneOff,
  Pin,
  PinOff,
  Radio,
  ScreenShare,
  ScreenShareOff,
  Video,
  VideoOff,
} from "lucide-react";
import styles from "./VoiceStage.module.css";

interface VoiceStageProps {
  roomId: string | undefined;
  /** Drawn over a full-screen presentation, which the filmstrip is not part of */
  cornerCameras?: React.ReactNode;
}

/** A live screen share. Muted for the person sharing it, who would otherwise
 *  hear their own machine back. */
const ScreenView: React.FC<{ stream: MediaStream; isLocal: boolean }> = ({
  stream,
  isLocal,
}) => {
  const ref = useVideoStream(stream);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={isLocal}
      className={styles.screenVideo}
    />
  );
};

interface TileProps {
  peer: VoicePeer;
  avatarUrl?: string;
  isSpeaking: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  compact?: boolean;
}

const ParticipantTile: React.FC<TileProps> = ({
  peer,
  avatarUrl,
  isSpeaking,
  isPinned,
  onTogglePin,
  compact,
}) => {
  const classes = [
    styles.tile,
    compact ? styles.tileCompact : "",
    isSpeaking ? styles.tileSpeaking : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes}>
      {/* The avatar stands in until the first frames arrive, and again once
          the roster says the camera is off. */}
      {peer.isCameraOn && peer.cameraStream ? (
        <CameraVideo stream={peer.cameraStream} isLocal={peer.isLocal} />
      ) : (
        <span className={styles.avatarWrap}>
          <Avatar
            src={avatarUrl}
            username={peer.username}
            size={compact ? "lg" : "xl"}
            className={peer.isMuted ? styles.avatarMuted : undefined}
          />
        </span>
      )}

      {peer.isScreenSharing && onTogglePin && (
        <button
          type="button"
          className={styles.tilePin}
          onClick={onTogglePin}
          aria-label={
            isPinned
              ? `Unpin ${peer.username}'s screen`
              : `Pin ${peer.username}'s screen`
          }
          aria-pressed={!!isPinned}
          title={isPinned ? "Unpin" : "Pin this screen"}
        >
          {isPinned ? <PinOff size={13} /> : <Pin size={13} />}
        </button>
      )}

      <span className={styles.nameplate}>
        {peer.isMuted ? (
          <MicOff size={13} className={styles.micOff} aria-label="Muted" />
        ) : (
          <Mic
            size={13}
            className={isSpeaking ? styles.micLive : styles.micOn}
            aria-hidden="true"
          />
        )}
        <span className={styles.nameplateText}>
          {peer.username}
          {peer.isLocal ? " (you)" : ""}
        </span>
        {peer.isScreenSharing && (
          <ScreenShare
            size={13}
            className={styles.sharing}
            aria-label="Sharing screen"
          />
        )}
      </span>
    </div>
  );
};

/** Everyone at once, on the largest tiles that still fit the stage. */
const Gallery: React.FC<{ count: number; children: React.ReactNode }> = ({
  count,
  children,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const fit = () => {
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      const { clientWidth, clientHeight } = grid;
      const tile = galleryTileWidth(count, clientWidth, clientHeight, gap);
      grid.style.setProperty("--tile-width", `${tile}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [count]);

  return (
    <div ref={ref} className={styles.gallery}>
      {children}
    </div>
  );
};

export const VoiceStage: React.FC<VoiceStageProps> = ({
  roomId,
  cornerCameras,
}) => {
  const {
    connectionState,
    peers,
    speakingIds,
    isAudioMuted,
    isDeafened,
    isCameraOn,
    isScreenSharing,
    connectAudio,
    disconnectAudio,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    toggleScreenShare,
  } = useRTC(roomId);
  const permissions = usePermissions();
  const avatarOf = useKnownAvatars();

  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showCameras, setShowCameras] = useState(true);
  const camerasVisible = isFullscreen && showCameras && !!cornerCameras;
  const stageRef = useRef<HTMLDivElement | null>(null);

  const inVoice = connectionState === "connected";
  const isJoining = connectionState === "connecting";

  // Anyone sharing, whether or not their first frame has arrived yet.
  const sharing = peers.filter((peer) => peer.isScreenSharing);
  // A pin on someone who has since stopped sharing is simply not in effect,
  // rather than something to clear and re-render for.
  const activePin = sharing.some((peer) => peer.userId === pinnedId)
    ? pinnedId
    : null;
  const presenter =
    sharing.find((peer) => peer.userId === activePin) ??
    // Someone else's screen is what you came to look at; your own is a preview.
    sharing.find((peer) => !peer.isLocal) ??
    sharing[0] ??
    null;

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const element = stageRef.current;
    if (!element) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void element.requestFullscreen().catch(() => {});
    }
  }, []);

  const controls = (
    <div className={styles.controls}>
      {inVoice || isJoining ? (
        <>
          <Tooltip content={isAudioMuted ? "Unmute" : "Mute"}>
            <button
              type="button"
              className={`${styles.ctrl} ${isAudioMuted ? styles.ctrlDanger : ""}`}
              onClick={toggleMute}
              aria-label={
                isAudioMuted ? "Unmute microphone" : "Mute microphone"
              }
              aria-pressed={isAudioMuted}
            >
              {isAudioMuted ? <MicOff size={20} /> : <Mic size={20} />}
            </button>
          </Tooltip>

          <Tooltip content={isDeafened ? "Undeafen" : "Deafen"}>
            <button
              type="button"
              className={`${styles.ctrl} ${isDeafened ? styles.ctrlDanger : ""}`}
              onClick={toggleDeafen}
              aria-label={isDeafened ? "Undeafen" : "Deafen"}
              aria-pressed={isDeafened}
            >
              {isDeafened ? (
                <HeadphoneOff size={20} />
              ) : (
                <Headphones size={20} />
              )}
            </button>
          </Tooltip>

          {permissions.can_stream_video && (
            <Tooltip
              content={isCameraOn ? "Turn off camera" : "Turn on camera"}
            >
              <button
                type="button"
                className={`${styles.ctrl} ${isCameraOn ? styles.ctrlAccent : ""}`}
                onClick={toggleCamera}
                aria-label={isCameraOn ? "Turn off camera" : "Turn on camera"}
                aria-pressed={isCameraOn}
              >
                {isCameraOn ? <Video size={20} /> : <VideoOff size={20} />}
              </button>
            </Tooltip>
          )}

          {permissions.can_share_screen && (
            <Tooltip
              content={isScreenSharing ? "Stop presenting" : "Present now"}
            >
              <button
                type="button"
                className={`${styles.ctrl} ${isScreenSharing ? styles.ctrlAccent : ""}`}
                onClick={toggleScreenShare}
                aria-label={
                  isScreenSharing ? "Stop presenting" : "Present your screen"
                }
                aria-pressed={isScreenSharing}
              >
                {isScreenSharing ? (
                  <ScreenShareOff size={20} />
                ) : (
                  <MonitorUp size={20} />
                )}
              </button>
            </Tooltip>
          )}

          {presenter && (
            <Tooltip
              content={isFullscreen ? "Exit full screen" : "Full screen"}
            >
              <button
                type="button"
                className={styles.ctrl}
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
              >
                {isFullscreen ? (
                  <Minimize2 size={20} />
                ) : (
                  <Maximize2 size={20} />
                )}
              </button>
            </Tooltip>
          )}

          <Tooltip content="Leave voice">
            <button
              type="button"
              className={`${styles.ctrl} ${styles.ctrlLeave}`}
              onClick={disconnectAudio}
              aria-label="Leave voice"
            >
              <PhoneOff size={20} />
            </button>
          </Tooltip>
        </>
      ) : (
        permissions.can_stream_audio && (
          <button
            type="button"
            className={styles.joinBtn}
            onClick={() => void connectAudio()}
            aria-label="Join voice channel"
          >
            <Radio size={16} aria-hidden="true" />
            Join voice
          </button>
        )
      )}
    </div>
  );

  if (peers.length === 0) {
    return (
      <div className={styles.shell}>
        <div className={styles.empty}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <Radio size={28} />
          </span>
          <span className={styles.emptyTitle}>
            {isJoining ? "Connecting…" : "No one is in voice"}
          </span>
          <span className={styles.emptyBody}>
            Join to talk, turn on your camera, or present your screen for
            everyone in the room.
          </span>
        </div>
        {controls}
      </div>
    );
  }

  // ── Presentation mode ─────────────────────────────────────────────────
  // One screen fills the stage and everyone else shrinks to a filmstrip beside
  // it, the way a call behaves the moment someone starts presenting.
  if (presenter) {
    const others = peers.filter((peer) => peer.userId !== presenter.userId);

    return (
      <div className={styles.shell}>
        <div className={styles.body}>
          <div
            className={styles.stageMain}
            ref={stageRef}
            data-cameras={camerasVisible || undefined}
          >
            {presenter.screenStream ? (
              <ScreenView
                stream={presenter.screenStream}
                isLocal={presenter.isLocal}
              />
            ) : (
              <div className={styles.awaitingScreen}>
                <Monitor size={26} aria-hidden="true" />
                <span>Waiting for {presenter.username}&apos;s screen…</span>
              </div>
            )}

            {camerasVisible && cornerCameras}

            <span className={styles.presenterChip}>
              <ScreenShare
                size={13}
                className={styles.sharing}
                aria-hidden="true"
              />
              <span className={styles.nameplateText}>
                {presenter.isLocal
                  ? "You are presenting"
                  : `${presenter.username} is presenting`}
              </span>
            </span>

            <div className={styles.stageActions}>
              {sharing.length > 1 && (
                <button
                  type="button"
                  className={styles.stageBtn}
                  onClick={() =>
                    setPinnedId((prev) =>
                      prev === presenter.userId ? null : presenter.userId,
                    )
                  }
                  aria-label={
                    activePin === presenter.userId
                      ? "Unpin this screen"
                      : "Pin this screen"
                  }
                  aria-pressed={activePin === presenter.userId}
                  title={
                    activePin === presenter.userId
                      ? "Unpin"
                      : "Keep this screen"
                  }
                >
                  {activePin === presenter.userId ? (
                    <PinOff size={15} />
                  ) : (
                    <Pin size={15} />
                  )}
                </button>
              )}
              {isFullscreen && cornerCameras && (
                <button
                  type="button"
                  className={styles.stageBtn}
                  onClick={() => setShowCameras((shown) => !shown)}
                  aria-label="Show cameras"
                  aria-pressed={showCameras}
                  title={showCameras ? "Hide cameras" : "Show cameras"}
                >
                  <CircleUserRound size={15} />
                </button>
              )}
              <button
                type="button"
                className={styles.stageBtn}
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
                title={isFullscreen ? "Exit full screen" : "Full screen"}
              >
                {isFullscreen ? (
                  <Minimize2 size={15} />
                ) : (
                  <Maximize2 size={15} />
                )}
              </button>
            </div>
          </div>

          <div className={styles.filmstrip}>
            <ParticipantTile
              peer={presenter}
              avatarUrl={avatarOf(presenter.userId)}
              isSpeaking={speakingIds.has(presenter.userId)}
              isPinned={activePin === presenter.userId}
              onTogglePin={() =>
                setPinnedId((prev) =>
                  prev === presenter.userId ? null : presenter.userId,
                )
              }
              compact
            />
            {others.map((peer) => (
              <ParticipantTile
                key={peer.userId}
                peer={peer}
                avatarUrl={avatarOf(peer.userId)}
                isSpeaking={speakingIds.has(peer.userId)}
                isPinned={activePin === peer.userId}
                onTogglePin={() =>
                  setPinnedId((prev) =>
                    prev === peer.userId ? null : peer.userId,
                  )
                }
                compact
              />
            ))}
          </div>
        </div>
        {controls}
      </div>
    );
  }

  // ── Gallery ───────────────────────────────────────────────────────────
  return (
    <div className={styles.shell}>
      <div className={styles.body}>
        <Gallery count={peers.length}>
          {peers.map((peer) => (
            <ParticipantTile
              key={peer.userId}
              peer={peer}
              avatarUrl={avatarOf(peer.userId)}
              isSpeaking={speakingIds.has(peer.userId)}
            />
          ))}
        </Gallery>
      </div>
      {controls}
    </div>
  );
};
