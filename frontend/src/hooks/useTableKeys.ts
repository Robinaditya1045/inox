import { useEffect, useRef } from "react";
import {
  isTalkKey,
  type KeyTarget,
  readKey,
  type TableKey,
} from "../utils/poker/keys";

function targetOf(target: EventTarget | null): KeyTarget {
  if (!(target instanceof Element)) return "other";
  if (target.closest("input, textarea, select, [contenteditable]")) {
    return "typing";
  }
  return target.closest("button, a, summary, [role='button']")
    ? "button"
    : "other";
}

const pressOf = (e: KeyboardEvent) => ({
  key: e.key,
  repeat: e.repeat,
  ctrlKey: e.ctrlKey,
  metaKey: e.metaKey,
  altKey: e.altKey,
  target: targetOf(e.target),
});

/** A dialog or an open menu has the keys. */
const isCovered = () =>
  document.querySelector("[role='dialog'], [role='menu']") !== null;

/** Calls back for the table's keys, except under a dialog or an open menu. */
export const useTableKeys = (isOn: boolean, onKey: (key: TableKey) => void) => {
  const onKeyRef = useRef(onKey);
  useEffect(() => {
    onKeyRef.current = onKey;
  });

  useEffect(() => {
    if (!isOn) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isCovered()) return;
      const key = readKey(pressOf(e));
      if (!key) return;
      // R moves the focus to a field, which would get the letter as well.
      e.preventDefault();
      onKeyRef.current(key);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOn]);
};

/** Calls back when the talk key goes down and when it comes up again. */
export const useTalkKey = (isOn: boolean, onKey: (isDown: boolean) => void) => {
  const onKeyRef = useRef(onKey);
  useEffect(() => {
    onKeyRef.current = onKey;
  });

  useEffect(() => {
    if (!isOn) return;
    let isDown = false;
    const change = (next: boolean) => {
      if (next === isDown) return;
      isDown = next;
      onKeyRef.current(next);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isCovered()) return;
      if (isTalkKey(pressOf(e))) change(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "t") change(false);
    };
    // Another window gets to see it come up.
    const letGo = () => change(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", letGo);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", letGo);
      letGo();
    };
  }, [isOn]);
};
