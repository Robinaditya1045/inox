import React from "react";
import { CHECK_STEPS, type CheckView } from "../../utils/poker/voiceCheck";
import { Button } from "../common/Button";
import styles from "./VoiceCheck.module.css";

interface VoiceCheckPanelProps {
  view: CheckView;
  onAgain: () => void;
  /** Skips what is left of it, or closes the result */
  onClose: () => void;
}

/** Four phrases to say before chips depend on them, and how that went. */
export const VoiceCheckPanel: React.FC<VoiceCheckPanelProps> = ({
  view: { step, phrase, hint, result },
  onAgain,
  onClose,
}) => (
  <section className={styles.panel} aria-label="Voice check">
    {result ? (
      <>
        <div className={styles.words} role="status">
          <h2 className={styles.title}>
            {result.right === CHECK_STEPS
              ? "You can play by voice"
              : result.right > 0
                ? `I understood ${result.right} of ${CHECK_STEPS}`
                : "I didn’t understand any"}
          </h2>
          {result.advice.length === 0 ? (
            <p className={styles.text}>
              Say your move when it’s your turn. The buttons work as well.
            </p>
          ) : (
            <ul className={styles.advice}>
              {result.advice.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.buttons}>
          {(result.isUnsafe || result.right < CHECK_STEPS) && (
            <Button size="sm" variant="secondary" onClick={onAgain}>
              Try again
            </Button>
          )}
          <Button size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </>
    ) : (
      <>
        <div className={styles.words} role="status">
          <p className={styles.text}>
            Checking your voice, {step} of {CHECK_STEPS}. Say:
          </p>
          <p className={styles.phrase}>“{phrase}”</p>
          <p className={styles.hint}>{hint}</p>
        </div>
        <div className={styles.buttons}>
          <Button size="sm" variant="secondary" onClick={onClose}>
            Skip
          </Button>
        </div>
      </>
    )}
  </section>
);
