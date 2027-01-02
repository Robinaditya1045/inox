import React, { useContext } from "react";
import {
  type SetTablePref,
  TablePrefsContext,
} from "../../hooks/useTablePrefs";
import { useVoice } from "../../hooks/useVoice";
import { deviceVoice } from "../../speech/dealerVoice";
import { Button } from "../common/Button";
import { ChoiceTiles } from "../common/ChoiceTiles";
import { Modal } from "../common/Modal";
import { SwitchRow } from "../common/SwitchRow";
import tableStyles from "./TableModal.module.css";
import styles from "./VoiceSettings.module.css";

interface VoiceSettingsFormProps {
  setPref: SetTablePref;
  /** This device can read English aloud by itself */
  hasDealerVoice: boolean;
  onClose: () => void;
}

const STYLES = [
  { id: "now", label: "Act at once", detail: "No time to cancel" },
  { id: "pause", label: "Short pause", detail: "0.7 seconds to cancel" },
  { id: "ask", label: "Always ask", detail: "You say “yes” first" },
] as const;

const WORDS: [string, string][] = [
  [
    "On your turn",
    "“fold”, “check”, “call”, “bet fifty”, “raise to two hundred”, “half pot”, “all in”",
  ],
  ["After a hand", "“show”, “muck”"],
  [
    "While you hold to talk",
    "“what’s the pot?”, “how much to call?”, “deal me out”, “deal me in”",
  ],
];

export const VoiceSettingsForm: React.FC<VoiceSettingsFormProps> = ({
  setPref,
  hasDealerVoice,
  onClose,
}) => {
  const { voiceStyle, holdOnly, dealer } = useContext(TablePrefsContext);
  const { status, turnOff, startCheck } = useVoice();
  return (
    <div className={tableStyles.form}>
      <div>
        <ChoiceTiles
          legend="When I say a move"
          choices={[...STYLES]}
          value={voiceStyle}
          onChange={(style) => setPref("voiceStyle", style)}
        />
        <p className={styles.note}>
          Going all in always asks first. So does a move you weren’t heard
          clearly in.
        </p>
      </div>
      <SwitchRow
        label="Listen only while I hold to talk"
        description="Best when another player is in the same room."
        checked={holdOnly}
        onChange={(on) => setPref("holdOnly", on)}
      />
      <SwitchRow
        label="Dealer’s voice"
        description={
          hasDealerVoice
            ? "Says when it’s your turn and who won. Wear headphones, or your microphone passes it on to the others."
            : "There is no English voice on this device."
        }
        checked={dealer && hasDealerVoice}
        disabled={!hasDealerVoice}
        onChange={(on) => setPref("dealer", on)}
      />
      <dl className={styles.words}>
        {WORDS.map(([when, words]) => (
          <div key={when}>
            <dt>{when}</dt>
            <dd>{words}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.note}>
        Your commands are understood on this device. No sound and no words are
        sent or kept for it, only how often you were understood. The voice call
        is separate, and carries what you say to the others.
      </p>
      <div className={tableStyles.footer}>
        <Button
          variant="ghost"
          onClick={() => {
            turnOff();
            onClose();
          }}
        >
          Turn voice off
        </Button>
        <Button
          variant="secondary"
          disabled={status !== "on"}
          onClick={() => {
            startCheck();
            onClose();
          }}
        >
          Check my voice
        </Button>
        <Button onClick={onClose}>Done</Button>
      </div>
    </div>
  );
};

export const VoiceSettings: React.FC<{
  isOpen: boolean;
  setPref: SetTablePref;
  onClose: () => void;
}> = ({ isOpen, setPref, onClose }) => (
  <Modal isOpen={isOpen} onClose={onClose} title="Playing by voice">
    <VoiceSettingsForm
      setPref={setPref}
      hasDealerVoice={deviceVoice(window.speechSynthesis) !== undefined}
      onClose={onClose}
    />
  </Modal>
);
