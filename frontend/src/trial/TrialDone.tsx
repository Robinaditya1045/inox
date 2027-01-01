import React, { useEffect, useState } from "react";
import { Alert } from "../components/common/Alert";
import { Button } from "../components/common/Button";
import { recap, type TrialResult } from "./score";
import { trialApi } from "./trialApi";
import type { TrialRun } from "./trialRun";
import { useLeaveWarning } from "./useLeaveWarning";
import type { WavRecorder } from "./wav";
import styles from "./TrialDone.module.css";

type SendState = "sending" | "sent" | "failed";

interface TrialDoneProps {
  run: TrialRun;
  recorder: WavRecorder | null;
  /** Everything has arrived, so nothing is lost when the phone locks. */
  onSent: () => void;
  onLeave: () => void;
}

/** Sends the results as soon as it shows, and keeps them until they arrive. */
export const TrialDone: React.FC<TrialDoneProps> = ({
  run,
  recorder,
  onSent,
  onLeave,
}) => {
  const [result] = useState(() => run.result());
  const [recording] = useState(() => recorder && recorder.toBlob());
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SendState>("sending");
  const [isStored, setIsStored] = useState(false);
  useLeaveWarning(state !== "sent");

  useEffect(() => {
    let current = true;
    trialApi
      .send(result, recording, () => current && setIsStored(true))
      .then(
        () => current && setState("sent"),
        () => current && setState("failed"),
      );
    return () => {
      current = false;
    };
  }, [attempt, result, recording]);

  useEffect(() => {
    if (state === "sent") onSent();
  }, [state, onSent]);

  return (
    <DoneScreen
      result={result}
      recordingMB={recording ? Math.ceil(recording.size / 1_000_000) : 0}
      state={state}
      isStored={isStored}
      onRetry={() => {
        setState("sending");
        setAttempt((n) => n + 1);
      }}
      onSave={() => {
        const json = JSON.stringify(result, null, 2);
        save(new Blob([json], { type: "application/json" }), "json");
        if (recording) save(recording, "wav");
      }}
      onLeave={onLeave}
    />
  );
};

interface DoneScreenProps {
  result: TrialResult;
  /** 0 when there is no recording. */
  recordingMB: number;
  state: SendState;
  /** The results are in, if not yet the recording. */
  isStored: boolean;
  onRetry: () => void;
  onSave: () => void;
  onLeave: () => void;
}

export const DoneScreen: React.FC<DoneScreenProps> = ({
  result,
  recordingMB,
  state,
  isStored,
  onRetry,
  onSave,
  onLeave,
}) => (
  <section className={styles.done}>
    <h1 className={styles.title}>Done</h1>
    <p>{recap(result)}</p>

    {state === "sending" && (
      <Alert tone="info">
        {isStored
          ? `Your results have arrived. Sending your recording (${recordingMB} MB) as well, which can take a few minutes. Keep this page open if you can…`
          : "Sending your results…"}
      </Alert>
    )}
    {state === "sent" && (
      <Alert tone="success">
        Thanks, that’s everything. You can close this page.
      </Alert>
    )}
    {state === "failed" && (
      <Alert>
        {isStored
          ? "Your results have arrived, but your recording didn’t. It isn’t lost yet: keep this page open."
          : "Your results didn’t reach Inox. Nothing is lost yet: keep this page open."}
      </Alert>
    )}

    <div className={styles.actions}>
      {state === "failed" && <Button onClick={onRetry}>Try again</Button>}
      {state !== "sent" && (state === "failed" || isStored) && (
        <Button variant="secondary" onClick={onSave}>
          Save a copy
        </Button>
      )}
      {isStored && (
        <Button
          variant={state === "sent" ? "primary" : "secondary"}
          onClick={onLeave}
        >
          Leave
        </Button>
      )}
    </div>
  </section>
);

/** Downloads a file to this device. */
function save(file: Blob, extension: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `voice-trial.${extension}`;
  link.click();
  // Safari reads the file a moment after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
