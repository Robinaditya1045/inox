import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from "react";
import { useRTC } from "../hooks/useRTC";
import type { SpeechEngine } from "../speech/engine";
import { startMoveListener } from "../speech/moveListener";
import { pauseCause, type PauseCause } from "./pauseCause";
import { TrialDone } from "./TrialDone";
import type { TrialRun } from "./trialRun";
import { TrialScreen } from "./TrialScreen";
import { useLeaveWarning } from "./useLeaveWarning";
import type { WavRecorder } from "./wav";

const TICK_MS = 250;
/** Sound comes 50 times a second. This long without any, and nobody is heard. */
const SILENT_AFTER_MS = 1000;

/** One person's trial, with everything it needs loaded. */
export interface Trial {
  run: TrialRun;
  engine: SpeechEngine;
  /** Only for people who agreed to be recorded. */
  recorder: WavRecorder | null;
}

interface TrialSessionProps {
  trial: Trial;
  onLeave: () => void;
}

/** Takes one person through the trial, then sends what came of it. */
export const TrialSession: React.FC<TrialSessionProps> = ({
  trial,
  onLeave,
}) => {
  const { run, recorder } = trial;
  const view = useSyncExternalStore(run.subscribe, () => run.view);
  return view.step === "done" ? (
    <TrialDone run={run} recorder={recorder} onLeave={onLeave} />
  ) : (
    <Listening trial={trial} view={view} />
  );
};

const PAUSED: Record<PauseCause, string> = {
  hidden: "Paused while this page is in the background.",
  connecting: "Connecting to the call…",
  failed:
    "Paused: the call didn’t connect. Check that this page may use your microphone.",
  left: "Paused: you’re not in the call.",
  muted: "Paused: you’re muted, so nobody can hear you.",
  silent: "Paused: your microphone stopped.",
};

type ScreenProps = ComponentProps<typeof TrialScreen>;

const Listening: React.FC<{ trial: Trial; view: ScreenProps["view"] }> = ({
  trial: { run, engine, recorder },
  view,
}) => {
  const rtc = useRTC();
  const isVisible = useSyncExternalStore(onVisibilityChange, isPageVisible);
  const [hasSound, setHasSound] = useState(true);
  const cause = pauseCause({
    isVisible,
    connectionState: rtc.connectionState,
    isMuted: rtc.isAudioMuted,
    hasSound,
  });

  // Both are for the microphone and the clock below, which run between renders.
  const isListening = useRef(false);
  const lastSoundMs = useRef(0);
  useEffect(() => {
    isListening.current = cause === null;
  }, [cause]);

  const mic = rtc.peers.find((peer) => peer.isLocal)?.audioStream;
  useEffect(() => {
    if (!mic) return;
    lastSoundMs.current = performance.now();
    const listener = startMoveListener({
      stream: mic,
      engine,
      onHeard: (heard) => run.heard(heard),
      onFrame: ({ samples }) => {
        lastSoundMs.current = performance.now();
        if (isListening.current) recorder?.add(samples);
      },
    });
    return () => listener.stop();
  }, [mic, engine, run, recorder]);

  useEffect(() => {
    const clock = setInterval(() => {
      const now = performance.now();
      setHasSound(now - lastSoundMs.current < SILENT_AFTER_MS);
      run.tick(now, isListening.current);
    }, TICK_MS);
    return () => clearInterval(clock);
  }, [run]);

  useScreenAwake(isVisible);
  useLeaveWarning(true);

  const actions: Partial<
    Record<PauseCause, NonNullable<ScreenProps["paused"]>["action"]>
  > = {
    failed: { label: "Rejoin", onClick: () => void rtc.connectAudio() },
    left: { label: "Rejoin", onClick: () => void rtc.connectAudio() },
    muted: { label: "Unmute", onClick: rtc.toggleMute },
    silent: {
      label: "Use it again",
      // A microphone that was unplugged never comes back, so ask for it anew.
      onClick: () => {
        rtc.disconnectAudio();
        void rtc.connectAudio();
      },
    },
  };
  return (
    <TrialScreen
      view={view}
      paused={cause && { text: PAUSED[cause], action: actions[cause] }}
    />
  );
};

function onVisibilityChange(listener: () => void): () => void {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

function isPageVisible(): boolean {
  return document.visibilityState === "visible";
}

/** Keeps the screen on. Nobody touches it, so a phone would lock within a minute. */
function useScreenAwake(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    // A phone low on battery refuses. Then it locks, and the trial pauses.
    const lock = navigator.wakeLock.request("screen").catch(() => null);
    return () => void lock.then((held) => held?.release());
  }, [active]);
}
