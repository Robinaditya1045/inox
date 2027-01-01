import React, { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { Button } from "../components/common/Button";
import { EmptyState } from "../components/common/EmptyState";
import { AudioRenderer } from "../components/rtc/AudioRenderer";
import { useAuth } from "../hooks/useAuth";
import { useRoom } from "../hooks/useRoom";
import { useRoomSocket } from "../hooks/useRoomSocket";
import { useRTC } from "../hooks/useRTC";
import type { SpeechEngine } from "../speech/engine";
import { wsService } from "../services/ws/ws.service";
import { turnPhrases } from "../speech/phrases";
import { loadVosk, NoSpaceError } from "../speech/voskEngine";
import { screenAwake } from "../trial/screenAwake";
import { talkLength } from "../trial/script";
import { trialApi } from "../trial/trialApi";
import { TrialRun } from "../trial/trialRun";
import { TrialSession, type Trial } from "../trial/TrialSession";
import { TrialSetup, type TrialChoices } from "../trial/TrialSetup";
import { WavRecorder } from "../trial/wav";
import styles from "./VoiceTrialPage.module.css";

/** What the listener works at, and so what a recording of it is. */
const SAMPLE_RATE = 16000;
/** The server takes 45 MB, which is a little more than this. */
const LONGEST_RECORDING_SECONDS = 24 * 60;
/** How often to try a room that stays out of reach. */
const RECONNECT_MS = 10_000;

/**
 * Voice trial: people in an Inox voice call say poker commands, to find out
 * whether the listener is good enough to build the game on. Temporary.
 */
export const VoiceTrialPage: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const [address] = useSearchParams();
  const talkSeconds = talkLength(address.get("talk"));
  const withPrompts = address.get("prompts") !== "0";
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeRoom, joinRoom, disconnectFromRoom, roomError } = useRoom();
  const rtc = useRTC();
  const isRoomReady = !!activeRoom && activeRoom.id === roomId;
  // Only members may open the room's socket, and a first visit joins it just now.
  const { status: socket } = useRoomSocket(isRoomReady ? roomId : undefined);

  useEffect(() => {
    if (roomId) joinRoom(roomId).catch(() => {}); // roomError says why
  }, [roomId, joinRoom]);

  const [isInvited, setIsInvited] = useState<boolean | null>(null);
  useEffect(() => {
    // If even this can't be asked, they can still start, and save a copy at the end.
    trialApi.isInvited().then(setIsInvited, () => setIsInvited(true));
  }, []);

  // Set by every press of the button, so a second one loads the listener again.
  const [choices, setChoices] = useState<TrialChoices | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [loadError, setLoadError] = useState<"failed" | "full" | null>(null);
  const person = user?.username ?? "";

  useEffect(() => {
    if (!choices) return;
    let current = true;
    let loaded: SpeechEngine | undefined;
    loadVosk(turnPhrases()).then(
      (engine) => {
        if (!current) return engine.dispose();
        loaded = engine;
        const about = {
          person,
          startedAt: new Date().toISOString(),
          device: navigator.userAgent,
          output: choices.output,
          languages: choices.languages,
        };
        const recorder = choices.record
          ? new WavRecorder(SAMPLE_RATE, LONGEST_RECORDING_SECONDS)
          : null;
        setTrial({
          engine,
          run: new TrialRun(about, talkSeconds, {
            withPrompts,
            recordedMs: recorder ? () => recorder.recordedMs : undefined,
          }),
          recorder,
        });
      },
      (err) =>
        current &&
        setLoadError(err instanceof NoSpaceError ? "full" : "failed"),
    );
    return () => {
      current = false;
      loaded?.dispose();
    };
  }, [choices, person, talkSeconds, withPrompts]);

  useEffect(() => {
    if (!trial || !roomId || socket !== "CLOSED") return;
    // The socket gives up after five tries. Nobody should lose a quarter of an
    // hour of answers to that, so it is asked again for as long as this page is open.
    const again = setInterval(() => wsService.connect(roomId), RECONNECT_MS);
    return () => clearInterval(again);
  }, [trial, roomId, socket]);

  const [awake] = useState(() => screenAwake(navigator.wakeLock, document));
  useEffect(() => awake.off, [awake]);

  const start = (chosen: TrialChoices) => {
    // From the click itself: the microphone prompt, the others' sound and keeping
    // the screen on all need it.
    void rtc.connectAudio();
    awake.on();
    setLoadError(null);
    setChoices(chosen);
  };
  const leave = () => {
    rtc.disconnectAudio();
    disconnectFromRoom();
    navigate("/");
  };

  const status =
    isInvited === false
      ? "closed"
      : !isRoomReady || isInvited === null
        ? "joining"
        : (loadError ?? (choices ? "loading" : "ready"));
  if (roomError && !isRoomReady) {
    return (
      <main className={styles.page}>
        <EmptyState
          as="h1"
          tone="danger"
          icon={<ShieldAlert size={24} />}
          title="Room not accessible"
          description={roomError}
          action={<Button onClick={leave}>Return to Lobby</Button>}
        />
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <AudioRenderer peers={rtc.peers} isDeafened={rtc.isDeafened} />
      {trial ? (
        <TrialSession trial={trial} onSent={awake.off} onLeave={leave} />
      ) : (
        <TrialSetup
          talkSeconds={talkSeconds}
          withPrompts={withPrompts}
          status={status}
          onStart={start}
        />
      )}
      {trial && rtc.peers.length > 0 && (
        <p className={styles.call}>
          {`In the call: ${rtc.peers.map((peer) => (peer.isLocal ? "you" : peer.username)).join(", ")}`}
        </p>
      )}
    </main>
  );
};
