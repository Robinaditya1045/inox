import React, { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import { chips, readAmount } from "../../utils/poker/amounts";
import {
  limitsOf,
  PRESETS,
  presetOf,
  sayLimits,
  type SettingsForm,
  withBlind,
  withStart,
} from "../../utils/poker/settings";
import { SwitchRow } from "../common/SwitchRow";
import { TextField } from "../common/TextField";
import styles from "./TableSettingsFields.module.css";

interface TableSettingsFieldsProps {
  form: SettingsForm;
  errors: Partial<Record<keyof ReturnType<typeof limitsOf>, string>>;
  onChange: (form: SettingsForm) => void;
  isPrivate: boolean;
}

/** How fast people play, and the rest behind it, already filled in. */
export const TableSettingsFields: React.FC<TableSettingsFieldsProps> = ({
  form,
  errors,
  onChange,
  isPrivate,
}) => {
  const name = useId();
  const [isOpen, setIsOpen] = useState(false);
  // A mistake nobody can see can't be put right.
  const showMore = isOpen || Object.keys(errors).length > 0;
  const chosen = presetOf(form);
  const limits = limitsOf(form);
  const small = readAmount(form.small);

  const field = (
    key: keyof typeof limits,
    label: string,
    unit = "",
    update = (value: string): SettingsForm => ({ ...form, [key]: value }),
  ) => (
    <TextField
      label={label}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={form[key]}
      onChange={(e) => onChange(update(e.target.value))}
      helperText={`${sayLimits(limits[key])}${unit}`}
      error={errors[key] && `Has to be ${errors[key]}${unit}`}
    />
  );

  return (
    <div className={styles.fields}>
      <fieldset className={styles.presets}>
        <legend>Time to act</legend>
        {PRESETS.map((preset) => (
          <label key={preset.id} className={styles.preset}>
            <input
              type="radio"
              name={name}
              value={preset.id}
              checked={chosen === preset.id}
              onChange={() => onChange({ ...form, act: String(preset.act) })}
            />
            <span className={styles.presetName}>{preset.label}</span>
            <span className={styles.presetTime}>{preset.act} seconds</span>
          </label>
        ))}
      </fieldset>

      <details
        className={styles.more}
        open={showMore}
        onToggle={(e) => setIsOpen(e.currentTarget.open)}
      >
        <summary>
          <ChevronRight size={16} aria-hidden="true" />
          More settings
        </summary>
        <div className={styles.grid}>
          {field("seats", "Seats")}
          {field("small", "Small blind", "", (value) => withBlind(form, value))}
          {field("start", "Starting chips", "", (value) =>
            withStart(form, value),
          )}
          {field("ante", "Ante")}
          {field("act", "Time to act", " seconds")}
          {field("bank", "Time bank", " seconds")}
          {field("pause", "Next hand after", " seconds")}
        </div>
        {small !== null && !errors.small && (
          <p className={styles.note}>
            Big blind {chips(2 * small)}. The time bank is extra time for each
            player, for the whole session.
          </p>
        )}
        <SwitchRow
          label="Rebuys"
          description="Players can go back up to the starting chips between hands."
          checked={form.rebuys}
          onChange={(rebuys) => onChange({ ...form, rebuys })}
        />
        {isPrivate && (
          <SwitchRow
            label="Approve who sits"
            description="A host lets each person take a seat."
            checked={form.approve}
            onChange={(approve) => onChange({ ...form, approve })}
          />
        )}
      </details>
    </div>
  );
};
