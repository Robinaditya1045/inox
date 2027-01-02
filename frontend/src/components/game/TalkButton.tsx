import React, { useEffect, useRef } from "react";
import { Mic } from "lucide-react";
import { useTablePref } from "../../hooks/useTablePrefs";
import { useTalkKey } from "../../hooks/useTableKeys";
import { Button } from "../common/Button";
import styles from "./VoiceStrip.module.css";

/** The table listens to whatever I say for as long as this, or T, is held. */
export const TalkButton: React.FC<{
  isHeld: boolean;
  onHold: (isDown: boolean) => void;
}> = ({ isHeld, onHold }) => {
  const keys = useTablePref("keys");
  useTalkKey(keys, onHold);

  const onHoldRef = useRef(onHold);
  useEffect(() => {
    onHoldRef.current = onHold;
  });
  // It can go while it is held, and nobody would say that it was let go.
  useEffect(() => () => onHoldRef.current(false), []);

  const isHoldKey = (key: string) => key === " " || key === "Enter";
  return (
    <Button
      size="sm"
      variant={isHeld ? "primary" : "secondary"}
      className={styles.talk}
      icon={<Mic size={15} />}
      aria-pressed={isHeld}
      aria-keyshortcuts={keys ? "T" : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // A thumb wanders, and it is still held.
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(true);
      }}
      onLostPointerCapture={() => onHold(false)}
      onKeyDown={(e) => {
        if (!isHoldKey(e.key)) return;
        e.preventDefault();
        if (!e.repeat) onHold(true);
      }}
      onKeyUp={(e) => isHoldKey(e.key) && onHold(false)}
      onBlur={() => onHold(false)}
      // A long press would open a menu on a phone.
      onContextMenu={(e) => e.preventDefault()}
    >
      Hold to talk{keys && <kbd className={styles.key}>T</kbd>}
    </Button>
  );
};
