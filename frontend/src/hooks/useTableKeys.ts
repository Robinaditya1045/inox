import { useEffect, useRef } from "react";
import { type KeyTarget, readKey, type TableKey } from "../utils/poker/keys";

function targetOf(target: EventTarget | null): KeyTarget {
  if (!(target instanceof Element)) return "other";
  if (target.closest("input, textarea, select, [contenteditable]")) {
    return "typing";
  }
  return target.closest("button, a, summary, [role='button']")
    ? "button"
    : "other";
}

/** Calls back for the table's keys, except under a dialog or an open menu. */
export const useTableKeys = (isOn: boolean, onKey: (key: TableKey) => void) => {
  const onKeyRef = useRef(onKey);
  useEffect(() => {
    onKeyRef.current = onKey;
  });

  useEffect(() => {
    if (!isOn) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (document.querySelector("[role='dialog'], [role='menu']")) return;
      const key = readKey({
        key: e.key,
        repeat: e.repeat,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        target: targetOf(e.target),
      });
      if (!key) return;
      // R moves the focus to a field, which would get the letter as well.
      e.preventDefault();
      onKeyRef.current(key);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOn]);
};
