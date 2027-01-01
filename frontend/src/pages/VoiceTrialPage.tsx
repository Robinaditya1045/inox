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
import { turnPhrases } from "../speech/phrases";
import { loadVosk } from "../speech/voskEngine";
import { talkLength } from "../trial/script";
import { TrialRun } from "../trial/trialRun";
import { TrialSession, type Trial } from "../trial/TrialSession";
import { TrialSetup, type TrialChoices } from "../trial/TrialSetup";
import { WavRecorder } from "../trial/wav";
import styles from "./VoiceTrialPage.module.css";

/** What the listener works at, and so what a recording of it is. */
const SAMPLE_RATE = 16000;
/** The server takes 45 MB, which is a little more than this. */
const LONGEST_RECORDING_SECONDS = 24 * 60;

/**
 * Voice trial: people in an Inox voice call say poker commands, to find out
 * whether the listener is good enough to build the game on. Temporary.
 */
export const VoiceTrialPage: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const talkSeconds = talkLength(useSearchParams()[0].get("talk"));
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeRoom, joinRoom, disconnectFromRoom, roomError } = useRoom();
  const rtc = useRTC();
  const isRoomReady = !!activeRoom && activeRoom.id === roomId;
  // Only members may open the room's socket, and a first visit joins it just now.
  useRoomSocket(isRoomReady ? roomId : undefined);

  useEffect(() => {
    if (roomId) joinRoom(roomId).catch(() => {}); // roomError says why
  }, [roomId, joinRoom]);

  // Set by every press of the button, so a second one loads the listener again.
  const [choices, setChoices] = useState<TrialChoices | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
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
        setTrial({
          engine,
          run: new TrialRun(about, talkSeconds),
          recorder: choices.record
            ? new WavRecorder(SAMPLE_RATE, LONGEST_RECORDING_SECONDS)
            : null,
        });
      },
      () => current && setLoadFailed(true),
    );
    return () => {
      current = false;
      loaded?.dispose();
    };
  }, [choices, person, talkSeconds]);

  const start = (chosen: TrialChoices) => {
    // From the click itself: the microphone prompt and the others' sound need it.
    void rtc.connectAudio();
    setLoadFailed(false);
    setChoices(chosen);
  };
  const leave = () => {
    rtc.disconnectAudio();
    disconnectFromRoom();
    navigate("/");
  };

  const status = !isRoomReady
    ? "joining"
    : loadFailed
      ? "failed"
      : choices
        ? "loading"
        : "ready";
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
        <TrialSession trial={trial} onLeave={leave} />
      ) : (
        <TrialSetup talkSeconds={talkSeconds} status={status} onStart={start} />
      )}
      {trial && rtc.peers.length > 0 && (
        <p className={styles.call}>
          {`In the call: ${rtc.peers.map((peer) => (peer.isLocal ? "you" : peer.username)).join(", ")}`}
        </p>
      )}
    </main>
  );
};
