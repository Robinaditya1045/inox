import React, { useId } from "react";
import styles from "./ChoiceTiles.module.css";

interface ChoiceTilesProps<T extends string> {
  legend: string;
  choices: { id: T; label: string; detail: string }[];
  /** Null while none of them fits */
  value: T | null;
  onChange: (id: T) => void;
}

/** One of a few, each with a word on what it means. */
export const ChoiceTiles = <T extends string>({
  legend,
  choices,
  value,
  onChange,
}: ChoiceTilesProps<T>): React.ReactElement => {
  const name = useId();
  return (
    <fieldset className={styles.tiles}>
      <legend>{legend}</legend>
      {choices.map(({ id, label, detail }) => (
        <label key={id} className={styles.tile}>
          <input
            type="radio"
            name={name}
            value={id}
            checked={value === id}
            onChange={() => onChange(id)}
          />
          <span className={styles.label}>{label}</span>
          <span className={styles.detail}>{detail}</span>
        </label>
      ))}
    </fieldset>
  );
};
