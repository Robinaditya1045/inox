import type { TableSettings } from "../../types/game";
import { chips, readAmount } from "./amounts";

export const DEFAULT_SETTINGS: TableSettings = {
  seats: 6,
  small: 5,
  ante: 0,
  start: 1000,
  rebuys: true,
  approve: false,
  act: 30,
  bank: 60,
  pause: 5,
};

export const PRESETS = [
  { id: "casual", label: "Casual", act: 60 },
  { id: "standard", label: "Standard", act: 30 },
  { id: "fast", label: "Fast", act: 15 },
] as const;
export type PresetId = (typeof PRESETS)[number]["id"];

type NumberField = Exclude<keyof TableSettings, "rebuys" | "approve">;
const FIELDS: NumberField[] = [
  "seats",
  "small",
  "ante",
  "start",
  "act",
  "bank",
  "pause",
];

/** Settings while somebody types them. */
export type SettingsForm = Record<NumberField, string> &
  Pick<TableSettings, "rebuys" | "approve"> & {
    /** Nobody has chosen the starting chips, so they stay at 100 big blinds. */
    followsBlinds: boolean;
  };

const evenStart = (small: number) => 200 * small;

export const asForm = (s: TableSettings): SettingsForm => ({
  seats: String(s.seats),
  small: String(s.small),
  ante: String(s.ante),
  start: String(s.start),
  act: String(s.act),
  bank: String(s.bank),
  pause: String(s.pause),
  rebuys: s.rebuys,
  approve: s.approve,
  followsBlinds: s.start === evenStart(s.small),
});

export function withBlind(form: SettingsForm, small: string): SettingsForm {
  const read = readAmount(small);
  return {
    ...form,
    small,
    start: form.followsBlinds && read ? String(evenStart(read)) : form.start,
  };
}

export const withStart = (form: SettingsForm, start: string): SettingsForm => ({
  ...form,
  start,
  followsBlinds: false,
});

export const presetOf = (form: SettingsForm): PresetId | null =>
  PRESETS.find((p) => String(p.act) === form.act.trim())?.id ?? null;

/**
 * The lowest and highest each number can be. The server decides (Settings.Check in
 * backend/internal/game/settings.go); this is so that people hear it while they type.
 */
export function limitsOf(
  form: SettingsForm,
): Record<NumberField, [low: number, high: number]> {
  const big = 2 * (readAmount(form.small) ?? 0);
  return {
    seats: [2, 9],
    small: [1, 500],
    ante: [0, big],
    start: [20 * big, 500 * big],
    act: [15, 60],
    bank: [0, 120],
    pause: [3, 15],
  };
}

export const sayLimits = ([low, high]: [number, number]): string =>
  `${chips(low)} to ${chips(high)}`;

/** What was typed, as settings, or what to put right about each field. */
export function readForm(form: SettingsForm): {
  settings: TableSettings | null;
  errors: Partial<Record<NumberField, string>>;
} {
  const limits = limitsOf(form);
  const read = {} as Record<NumberField, number>;
  const errors: Partial<Record<NumberField, string>> = {};
  for (const field of FIELDS) {
    const n = readAmount(form[field]);
    const [low, high] = limits[field];
    if (n === null || n < low || n > high)
      errors[field] = sayLimits([low, high]);
    else read[field] = n;
  }
  // Their limits come from the blind, so they mean nothing until it is right.
  if (errors.small) {
    delete errors.ante;
    delete errors.start;
  }
  const settings =
    Object.keys(errors).length > 0
      ? null
      : { ...read, rebuys: form.rebuys, approve: form.approve };
  return { settings, errors };
}
