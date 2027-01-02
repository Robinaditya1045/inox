export type TableKey = "fold" | "call" | "raise" | "yes" | "no";

/** What has the focus: something to type in, something Enter presses, or neither. */
export type KeyTarget = "typing" | "button" | "other";

const KEYS: Record<string, TableKey> = {
  f: "fold",
  c: "call",
  r: "raise",
  enter: "yes",
  escape: "no",
};

interface KeyPress {
  key: string;
  repeat: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: KeyTarget;
}

/** Not typed into something, held down, or part of a shortcut. */
const isForTable = (press: KeyPress): boolean =>
  !press.repeat &&
  !press.ctrlKey &&
  !press.metaKey &&
  !press.altKey &&
  press.target !== "typing";

/**
 * What a key press means at the table, or null. Space is left alone on purpose: it
 * presses whichever button was used last.
 */
export function readKey(press: KeyPress): TableKey | null {
  if (!isForTable(press)) return null;
  const key = KEYS[press.key.toLowerCase()] ?? null;
  return key === "yes" && press.target === "button" ? null : key;
}

/** T, which listens for as long as it is held. */
export const isTalkKey = (press: KeyPress): boolean =>
  isForTable(press) && press.key.toLowerCase() === "t";
