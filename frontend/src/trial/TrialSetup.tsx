import React, { type FormEvent } from "react";
import { Alert } from "../components/common/Alert";
import { Button } from "../components/common/Button";
import { TextField } from "../components/common/TextField";
import type { TrialResult } from "./score";
import { inWords, PROMPTS } from "./script";
import styles from "./TrialSetup.module.css";

export interface TrialChoices {
  output: TrialResult["output"];
  languages: string;
  record: boolean;
}

interface TrialSetupProps {
  talkSeconds: number;
  status: "joining" | "ready" | "loading" | "failed";
  /** Called straight from the click, which the microphone prompt needs. */
  onStart: (choices: TrialChoices) => void;
}

const OUTPUTS: { value: TrialChoices["output"]; label: string }[] = [
  { value: "headphones", label: "Headphones" },
  { value: "speakers", label: "Speakers" },
  { value: "bluetooth", label: "Bluetooth headset" },
];

/** About how long the prompts take. */
const PROMPTS_SECONDS = 300;

/** What the trial is, what it sends, and the questions before it starts. */
export const TrialSetup: React.FC<TrialSetupProps> = ({
  talkSeconds,
  status,
  onStart,
}) => {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onStart({
      output: form.get("output") as TrialChoices["output"],
      languages: String(form.get("languages")).trim(),
      record: form.has("record"),
    });
  };

  return (
    <form className={styles.setup} onSubmit={submit}>
      <div className={styles.intro}>
        <h1 className={styles.title}>Voice trial</h1>
        <p className={styles.lede}>
          {`You’ll say ${PROMPTS.length} short poker commands, then just chat with the others for ${inWords(talkSeconds)}. It takes about ${inWords(talkSeconds + PROMPTS_SECONDS)}.`}
        </p>
        <p>
          Your voice goes to the others in the call, as in any room. This page
          listens on your device. At the end it sends your results to Inox: what
          it asked for, which command it heard, how long that took, and which
          browser you used. No sound and no other words are sent, unless you
          tick the box below.
        </p>
      </div>

      <fieldset className={styles.fields} disabled={status === "loading"}>
        <div
          className={styles.outputs}
          role="radiogroup"
          aria-labelledby="output"
        >
          <span id="output" className={styles.label}>
            How are you listening?
          </span>
          {OUTPUTS.map(({ value, label }) => (
            <label key={value} className={styles.output}>
              <input
                type="radio"
                name="output"
                value={value}
                className="sr-only"
                required
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        <TextField
          label="Languages you’ll chat in"
          name="languages"
          placeholder="English, Hindi"
          maxLength={100}
          required
        />

        <label className={styles.record}>
          <input type="checkbox" name="record" />
          <span>
            Also record my voice and send it, to help improve this. Recordings
            stay on Inox’s server and are deleted when testing ends.
          </span>
        </label>
      </fieldset>

      {status === "failed" && (
        <Alert>
          The listener didn’t load. Check your connection and try again.
        </Alert>
      )}
      <div className={styles.start}>
        <Button
          type="submit"
          size="lg"
          disabled={status === "joining"}
          isLoading={status === "loading"}
        >
          {status === "failed" ? "Try again" : "Join the call and start"}
        </Button>
        <p role="status">
          {status === "joining" && "Joining the room…"}
          {status === "loading" &&
            "Loading the listener. About 45 MB, only the first time."}
        </p>
      </div>
    </form>
  );
};
