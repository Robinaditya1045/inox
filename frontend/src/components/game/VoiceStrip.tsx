import React, { type ReactNode, useContext } from "react";
import { Mic, Settings2 } from "lucide-react";
import { TablePrefsContext } from "../../hooks/useTablePrefs";
import { useGame } from "../../hooks/useGame";
import { useVoice } from "../../hooks/useVoice";
import type { GameState } from "../../types/game";
import { lowerFirst, sayAction } from "../../utils/poker/describe";
import { myTurn } from "../../utils/poker/moves";
import type { PendingMove } from "../../utils/poker/outbox";
import type { VoiceView } from "../../utils/poker/tableVoice";
import type { VoiceStatus } from "../../utils/poker/voiceStatus";
import { Button } from "../common/Button";
import { IconButton } from "../common/IconButton";
import { TalkButton } from "./TalkButton";
import { VoiceCheckPanel } from "./VoiceCheck";
import styles from "./VoiceStrip.module.css";

const PROBLEMS: Partial<Record<VoiceStatus, string>> = {
  blocked:
    "Your browser blocks the microphone. Allow it for this site, and try again.",
  missing:
    "No microphone was found, or something else is using it. The buttons still work.",
  silent: "No sound comes from your microphone. The buttons still work.",
  "no-space":
    "There isn’t enough free space on this device. Voice needs about 80 MB.",
  failed: "The listener didn’t load. Check your connection, and try again.",
};

/** What counts as said to the table right now. */
function sayState(
  voice: VoiceView,
  state: GameState,
  only: { isMuted: boolean; holdOnly: boolean },
): string {
  const { situation, note, isShowing, isWeak, heard } = voice;
  const isMyTurn = myTurn(state) !== null;
  if (isShowing) return "Showing your cards. Say “no” to stop it.";
  if (note) return note;
  if (situation === "talk") {
    if (only.isMuted)
      return "You’re muted. Hold to talk, and only the dealer hears you.";
    if (only.holdOnly) return "Hold to talk, and say your move on your turn.";
    return "Just talking. Your move counts on your turn.";
  }
  if (situation === "after") return "Say “show” or “muck” for your cards.";
  if (isWeak) {
    return heard
      ? `It heard “${heard}”. The buttons work too.`
      : "Voice keeps missing you. The buttons work too.";
  }
  if (situation === "question") return "Listening for your answer";
  if (situation === "amount") return "Listening for the amount";
  return isMyTurn
    ? "Listening for your move"
    : "Listening. Ask “what’s the pot?”, or say “deal me out”.";
}

/** A move on its way because I said it, for people who can't see the bar below. */
function sayPending(pending: PendingMove, state: GameState): string {
  const turn = myTurn(state);
  if (pending.source !== "voice" || pending.mode === "sent" || !turn) return "";
  if (pending.mode === "pause") {
    const move = lowerFirst(sayAction(pending.action, turn.options));
    return `Heard: ${move}. Say “cancel” to stop it.`;
  }
  const answers = pending.isCheck ? "“yes” or “no”" : "“confirm” or “cancel”";
  return `${pending.question} Say ${answers}.`;
}

/** Playing by voice: what counts as said to the table, and the button to hold. */
export const VoiceStrip: React.FC<{ onSettings: () => void }> = ({
  onSettings,
}) => {
  const { state, pending } = useGame();
  const { status, view, isMuted, turnOn, retry, key, startCheck, closeCheck } =
    useVoice();
  const { holdOnly } = useContext(TablePrefsContext);
  if (!state || state.me.seat < 0) return null;

  const strip = (light: string, text: ReactNode, buttons: ReactNode) => (
    <div className={styles.strip} role="group" aria-label="Playing by voice">
      <span className={styles.light} data-light={light} aria-hidden="true" />
      <p className={styles.text}>{text}</p>
      {buttons}
    </div>
  );
  if (status === "off") {
    return strip(
      "off",
      <>
        Say “call” or “raise to two hundred” instead of pressing.{" "}
        <span className={styles.extra}>The first time, it loads 45 MB.</span>
      </>,
      <Button
        size="sm"
        variant="secondary"
        icon={<Mic size={15} />}
        onClick={turnOn}
      >
        Play by voice
      </Button>,
    );
  }

  const settings = (
    <IconButton
      label="Voice settings"
      size="sm"
      tooltipSide="top"
      onClick={onSettings}
    >
      <Settings2 size={17} />
    </IconButton>
  );
  const problem = PROBLEMS[status];
  if (problem) {
    return strip(
      "problem",
      <span role="status">{problem}</span>,
      <>
        <Button size="sm" variant="secondary" onClick={retry}>
          Try again
        </Button>
        {settings}
      </>,
    );
  }
  if (status === "starting") {
    return strip(
      "off",
      <span role="status">
        Getting ready to listen. The first time takes longer.
      </span>,
      settings,
    );
  }

  const { voice, check, isSpeaking } = view;
  const hasCheck = check !== null && !check.result;
  const isChecking = hasCheck && !myTurn(state);
  const isListening = isChecking || voice.situation !== "talk";
  const light = !isListening ? "ready" : isSpeaking ? "hearing" : "listening";
  return (
    <>
      {strip(
        light,
        isChecking
          ? "Listening for the voice check"
          : hasCheck && voice.situation === "turn"
            ? "Listening. The voice check comes after your move."
            : sayState(voice, state, { isMuted, holdOnly }),
        <>
          <TalkButton isHeld={voice.isHeld} onHold={key} />
          {settings}
        </>,
      )}
      <p role="status" className="sr-only">
        {(pending && sayPending(pending, state)) || voice.note}
      </p>
      {check && !myTurn(state) && (
        <VoiceCheckPanel
          view={check}
          onAgain={startCheck}
          onClose={closeCheck}
        />
      )}
    </>
  );
};
