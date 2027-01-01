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
  /** False for a second chat, when nobody needs the prompts again. */
  withPrompts: boolean;
  status:
    | "joining"
    | "ready"
    | "loading"
    | "failed"
    /** The device has no room for the listener. */
    | "full"
    /** The server takes nothing from this person. */
    | "closed";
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
  withPrompts,
  status,
  onStart,
}) => {
  const length = inWords(talkSeconds);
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
          {withPrompts
            ? `You’ll say ${PROMPTS.length} short poker commands, then just chat with the others for ${length}. It takes about ${inWords(talkSeconds + PROMPTS_SECONDS)}.`
            : `You’ll just chat with the others for ${length}.`}
        </p>
        <p>
          Your voice goes to the others in the call, as in any room. This page
          listens on your device. At the end it sends your results to Inox: your
          username, your answers below, each command it asked for, what it
          heard, how sure it was and how long that took, anything it mistook for
          a move while you chatted, and which browser you used. No sound and no
          other words are sent, unless you tick the box below.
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
            Also record my voice and send it, to help improve this. Only the
            person who runs Inox uses it, with an AI assistant, on the server
            and on their own computer. It is deleted when testing ends.
          </span>
        </label>
      </fieldset>

      {status === "failed" && (
        <Alert>
          The listener didn’t load. Check your connection and try again.
        </Alert>
      )}
      {status === "full" && (
        <Alert>
          There isn’t enough free space on this device for the listener. It
          needs about 80 MB. Free some up and try again, or use another device.
        </Alert>
      )}
      {status === "closed" && (
        <Alert>
          This trial is only for people who were invited. Ask the person who
          sent you the link to add your username.
        </Alert>
      )}
      <div className={styles.start}>
        <Button
          type="submit"
          size="lg"
          disabled={status === "joining" || status === "closed"}
          isLoading={status === "loading"}
        >
          {status === "failed" || status === "full"
            ? "Try again"
            : "Join the call and start"}
        </Button>
        <p role="status">
          {status === "joining" && "Joining the room…"}
          {status === "loading" &&
            "Loading the listener. About 45 MB, only the first time. On a slow connection this takes a few minutes."}
        </p>
      </div>
    </form>
  );
};
