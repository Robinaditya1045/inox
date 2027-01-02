import React, { type ReactNode } from "react";
import { Check, CircleHelp, EarOff, X } from "lucide-react";
import { Button } from "../components/common/Button";
import { clock, type Outcome } from "./score";
import { PROMPTS } from "./script";
import type { TrialView } from "./trialRun";
import styles from "./TrialScreen.module.css";

interface TrialScreenProps {
  view: Exclude<TrialView, { step: "done" }>;
  /** Why the trial is paused, or null while it listens. */
  paused: {
    text: string;
    action?: { label: string; onClick: () => void };
  } | null;
}

/** What the person is asked to do right now, and what came of it. */
export const TrialScreen: React.FC<TrialScreenProps> = ({ view, paused }) => (
  <section className={styles.screen}>
    <div className={paused ? styles.dimmed : undefined}>
      {view.step === "say" ? <Say {...view} /> : <Talk {...view} />}
    </div>
    {paused && (
      <div className={styles.paused} role="status">
        {paused.text}
        {paused.action && (
          <Button size="sm" variant="secondary" onClick={paused.action.onClick}>
            {paused.action.label}
          </Button>
        )}
      </div>
    )}
  </section>
);

const Say: React.FC<Extract<TrialView, { step: "say" }>> = ({
  index,
  say,
  last,
}) => (
  <>
    <p className={styles.step}>
      Say this
      <span
        className={styles.count}
      >{`${index + 1} of ${PROMPTS.length}`}</span>
    </p>
    <h1 className={styles.prompt}>{say}</h1>
    <p className={styles.note} role="status">
      {last && <Heard {...last} />}
    </p>
  </>
);

const Talk: React.FC<Extract<TrialView, { step: "talk" }>> = ({
  secondsLeft,
  topic,
  moves,
}) => (
  <>
    <p className={styles.step}>
      Just talk
      <span className={styles.count}>{`${clock(secondsLeft)} left`}</span>
    </p>
    <h1 className={styles.topic}>{topic}</h1>
    <p className={styles.note}>
      {moves === 0
        ? "No false moves so far"
        : `${moves} false ${moves === 1 ? "move" : "moves"} so far`}
    </p>
  </>
);

const OUTCOMES: Record<
  Outcome,
  { icon: ReactNode; text: (heard: string | null) => string }
> = {
  right: { icon: <Check size={18} />, text: (heard) => `Heard: ${heard}` },
  asked: {
    icon: <CircleHelp size={18} />,
    text: (heard) => `Heard: ${heard}, but wasn’t sure`,
  },
  wrong: { icon: <X size={18} />, text: (heard) => `Heard: ${heard}` },
  missed: {
    icon: <EarOff size={18} />,
    text: () => "Didn’t catch that. On to the next one.",
  },
};

const Heard: React.FC<{ outcome: Outcome; heard: string | null }> = ({
  outcome,
  heard,
}) => {
  const { icon, text } = OUTCOMES[outcome];
  return (
    <span className={`${styles.heard} ${styles[outcome]}`}>
      <span aria-hidden="true">{icon}</span>
      {text(heard)}
    </span>
  );
};
