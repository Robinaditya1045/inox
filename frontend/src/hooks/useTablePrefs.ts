import { createContext, useCallback, useContext, useState } from "react";
import type { VoiceStyle } from "../utils/poker/moves";

/** How one person likes their table. Kept in this browser. */
export interface TablePrefs {
  /** A colour for each suit, rather than one for two */
  fourColours: boolean;
  /** F, C, R, Enter and Esc */
  keys: boolean;
  /** A sound when it is my turn and the page is in the background */
  sound: boolean;
  /** I play by voice */
  voice: boolean;
  voiceStyle: VoiceStyle;
  /** Listen only while the talk key is held */
  holdOnly: boolean;
  /** The dealer says whose turn it is and who won */
  dealer: boolean;
  /** How sure the listener has to be, from my voice check. Null before the first. */
  sure: number | null;
}

/** The ones that are on or off. */
type Switch = {
  [K in keyof TablePrefs]: TablePrefs[K] extends boolean ? K : never;
}[keyof TablePrefs];

export type SetTablePref = <K extends keyof TablePrefs>(
  pref: K,
  value: TablePrefs[K],
) => void;

const STORAGE_KEY = "inox_table_prefs";
export const TABLE_PREFS: TablePrefs = {
  fourColours: false,
  keys: true,
  sound: true,
  voice: false,
  voiceStyle: "pause",
  holdOnly: false,
  dealer: true,
  sure: null,
};

export const TablePrefsContext = createContext<TablePrefs>(TABLE_PREFS);
export const useTablePref = (pref: Switch): boolean =>
  useContext(TablePrefsContext)[pref];

function read(): TablePrefs {
  try {
    const kept = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return { ...TABLE_PREFS, ...kept };
  } catch {
    return TABLE_PREFS;
  }
}

export const useTablePrefs = () => {
  const [prefs, setPrefs] = useState(read);
  const setPref = useCallback<SetTablePref>((pref, value) => {
    setPrefs((prefs) => {
      const next = { ...prefs, [pref]: value };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable: it lasts as long as this page */
      }
      return next;
    });
  }, []);
  return { prefs, setPref };
};
