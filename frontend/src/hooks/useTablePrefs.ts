import { createContext, useCallback, useContext, useState } from "react";

/** How one person likes their table. Kept in this browser. */
export interface TablePrefs {
  /** A colour for each suit, rather than one for two */
  fourColours: boolean;
  /** F, C, R, Enter and Esc */
  keys: boolean;
  /** A sound when it is my turn and the page is in the background */
  sound: boolean;
}

const STORAGE_KEY = "inox_table_prefs";
const DEFAULTS: TablePrefs = { fourColours: false, keys: true, sound: true };

export const TablePrefsContext = createContext<TablePrefs>(DEFAULTS);
export const useTablePref = (pref: keyof TablePrefs): boolean =>
  useContext(TablePrefsContext)[pref];

function read(): TablePrefs {
  try {
    const kept = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return { ...DEFAULTS, ...kept };
  } catch {
    return DEFAULTS;
  }
}

export const useTablePrefs = () => {
  const [prefs, setPrefs] = useState(read);
  const setPref = useCallback((pref: keyof TablePrefs, on: boolean) => {
    setPrefs((prefs) => {
      const next = { ...prefs, [pref]: on };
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
