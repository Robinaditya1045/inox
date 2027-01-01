import { useEffect, useState } from "react";
import { leadsAway } from "../utils/linkGuard";

/**
 * Holds back links that lead out of this page while `isOn`. Returns where the last one
 * was going, for the page to ask about.
 */
export const useLeaveGuard = (isOn: boolean) => {
  const [destination, setDestination] = useState<string | null>(null);

  useEffect(() => {
    if (!isOn) return;
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element && e.target.closest("a");
      if (!link) return;
      const isPlain =
        e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
      const to = leadsAway(
        { href: link.href, target: link.target, isPlain },
        window.location.href,
      );
      if (to === null) return;
      // Before the router's own listener, which would follow it at once.
      e.preventDefault();
      e.stopPropagation();
      setDestination(to);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [isOn]);

  return { destination, stay: () => setDestination(null) };
};
