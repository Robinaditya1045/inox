import React, { useEffect, useRef, useState } from "react";
import type { MoveOptions } from "../../types/game";
import {
  chips,
  clampRaise,
  raiseOptions,
  raiseStep,
  readAmount,
} from "../../utils/poker/amounts";
import styles from "./RaisePanel.module.css";

interface RaisePanelProps {
  /** Ties it to the button that sends it, which is somewhere else */
  formId: string;
  options: MoveOptions;
  small: number;
  /** Opened by hand. Otherwise I may be typing somewhere else. */
  takesFocus: boolean;
  /** As typed */
  value: string;
  problem: string | null;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}

/** How much: a few usual bets, a slider, and a field for anything else. */
export const RaisePanel: React.FC<RaisePanelProps> = ({
  formId,
  options,
  small,
  takesFocus,
  value,
  problem,
  onChange,
  onSubmit,
  onClose,
}) => {
  const fieldRef = useRef<HTMLInputElement>(null);
  const [mayFocus] = useState(takesFocus);
  // Typing is quickest with a keyboard at hand. On a phone the field would bring one up
  // over the table.
  useEffect(() => {
    if (mayFocus && window.matchMedia("(pointer: fine)").matches) {
      fieldRef.current?.select();
    }
  }, [mayFocus]);

  const to = readAmount(value);
  const step = raiseStep(options, small);
  return (
    <form
      id={formId}
      className={styles.panel}
      aria-label="How much"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onClose();
      }}
    >
      <div className={styles.offers}>
        {raiseOptions(options).map((offer) => (
          <button
            key={offer.label}
            type="button"
            className={styles.offer}
            aria-pressed={to === offer.to}
            onClick={() => onChange(String(offer.to))}
          >
            <span>{offer.label}</span>
            <span className={styles.offerChips}>{chips(offer.to)}</span>
          </button>
        ))}
      </div>
      <div className={styles.exact}>
        <input
          type="range"
          className={styles.slider}
          aria-label="Amount"
          aria-valuetext={chips(clampRaise(to ?? options.min, options))}
          min={options.min}
          max={options.max}
          step={step}
          value={clampRaise(to ?? options.min, options)}
          onChange={(e) => {
            // The last step may not reach the end.
            const next = Number(e.target.value);
            onChange(String(next + step > options.max ? options.max : next));
          }}
        />
        <input
          ref={fieldRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className={styles.field}
          aria-label="Amount in chips"
          aria-invalid={problem !== null}
          aria-describedby={problem ? `${formId}-problem` : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {problem && (
        <p id={`${formId}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
    </form>
  );
};
