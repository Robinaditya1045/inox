import { useEffect, useState } from "react";

const TICK_MS = 250;

/**
 * Milliseconds since `at`, a reading of performance.now(), four times a second. Use it in
 * the smallest component that shows a time, since each tick draws that component again.
 */
export const useElapsed = (at: number): number => {
  const [now, setNow] = useState(at);
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // The last tick can be from before the newest `at`.
  return Math.max(now - at, 0);
};
