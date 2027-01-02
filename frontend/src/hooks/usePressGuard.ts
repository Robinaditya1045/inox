import {
  type KeyboardEvent,
  type MouseEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { PressGuard } from "../utils/pressGuard";

/**
 * When buttons count as others than before: when their words change, only when `what` does
 * (the words follow my own typing), or never (they came by a key, and not where I press).
 */
export type PressRule = "words" | "what" | "never";

/**
 * For an element whose buttons change under people's fingers: spread the result on it, and
 * it ignores presses for a moment after they do. `what` tells apart buttons that read the
 * same. A button with `data-at-once` always counts.
 */
export const usePressGuard = (what = "", rule: PressRule = "words") => {
  const ref = useRef<HTMLDivElement>(null);
  const [guard] = useState(() => new PressGuard());

  // After every render, since any of them can bring other buttons.
  useLayoutEffect(() => {
    const buttons = ref.current?.querySelectorAll("button") ?? [];
    const words = Array.from(buttons, (button) => button.textContent ?? "");
    guard.show(rule === "words" ? words : [], performance.now(), what);
  });

  const ignore = (e: MouseEvent) => {
    if (rule === "never" || guard.accepts(performance.now())) return;
    if ((e.target as Element).closest("[data-at-once]")) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return {
    ref,
    onClickCapture: ignore,
    // Or the button would have the focus, and Space would press it later.
    onMouseDownCapture: ignore,
    // Enter held down presses again and again, whatever has the focus by then.
    onKeyDownCapture: (e: KeyboardEvent) => {
      if (e.repeat && e.key === "Enter") e.preventDefault();
    },
  };
};
