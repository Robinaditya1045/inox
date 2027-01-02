import { useCallback, useEffect, useState } from "react";
import type { MicProblem } from "../utils/poker/voiceStatus";

interface CallMicrophone {
  /** What the call hears me with, if I am in it */
  stream: MediaStream | undefined;
  isConnecting: boolean;
}

/**
 * A microphone to listen to: the call's own while I am in the call, and otherwise one that
 * is opened for this and closed again.
 */
export const useMicrophone = (isWanted: boolean, call: CallMicrophone) => {
  const [own, setOwn] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<MicProblem | null>(null);
  const [attempt, setAttempt] = useState(0);
  // The call's, if it went silent and another was asked for.
  const [deaf, setDeaf] = useState<MediaStream | null>(null);

  const fromCall =
    call.stream && call.stream !== deaf ? call.stream : undefined;
  // The call is about to open it, and some phones give it to only one of two.
  const needsOwn = isWanted && !fromCall && !call.isConnecting;

  useEffect(() => {
    if (!needsOwn) return;
    let isOver = false;
    let opened: MediaStream | null = null;
    const open = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (isOver) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        opened = stream;
        setOwn(stream);
        setProblem(null);
      } catch (err) {
        if (isOver) return;
        const isRefused =
          err instanceof DOMException && err.name === "NotAllowedError";
        setProblem(isRefused ? "blocked" : "missing");
      }
    };
    void open();
    return () => {
      isOver = true;
      opened?.getTracks().forEach((track) => track.stop());
      setOwn(null);
    };
  }, [needsOwn, attempt]);

  const { stream } = call;
  const retry = useCallback(() => {
    setDeaf(stream ?? null);
    setProblem(null);
    setAttempt((n) => n + 1);
  }, [stream]);

  return {
    microphone: isWanted ? (fromCall ?? own) : null,
    problem,
    retry,
  };
};
