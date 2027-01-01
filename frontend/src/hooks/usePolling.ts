import { useEffect } from "react";

/**
 * Calls `refresh` on arrival, on an interval, and when the tab comes back into view.
 * Pauses while the tab is hidden.
 */
export const usePolling = (refresh: () => unknown, intervalMs: number) => {
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    // Deferred so arriving back from a room shows current activity straight away
    // without a synchronous state update inside the effect.
    const first = setTimeout(tick, 0);
    const interval = setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, intervalMs]);
};
