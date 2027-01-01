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

/**
 * What a key press means at the table, or null. Space is left alone on purpose: it
 * presses whichever button was used last.
 */
export function readKey(press: {
  key: string;
  repeat: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: KeyTarget;
}): TableKey | null {
  const { repeat, ctrlKey, metaKey, altKey, target } = press;
  if (repeat || ctrlKey || metaKey || altKey || target === "typing")
    return null;
  const key = KEYS[press.key.toLowerCase()] ?? null;
  return key === "yes" && target === "button" ? null : key;
}
