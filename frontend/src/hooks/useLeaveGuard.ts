import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { holdLeaving } from "../utils/leaving";
import { leadsAway } from "../utils/linkGuard";

/**
 * Holds back whatever leads out of this page while `isOn`: links, and anything that goes
 * through `leaveThen`. `go` is then what the last one wanted, for the page to ask about.
 */
export const useLeaveGuard = (isOn: boolean) => {
  const navigate = useNavigate();
  const [held, setHeld] = useState<{ go: () => void } | null>(null);

  useEffect(() => {
    if (!isOn) return;
    const release = holdLeaving((go) => setHeld({ go }));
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
      setHeld({ go: () => navigate(to) });
    };
    document.addEventListener("click", onClick, true);
    return () => {
      release();
      document.removeEventListener("click", onClick, true);
    };
  }, [isOn, navigate]);

  return { isAsking: held !== null, go: held?.go, stay: () => setHeld(null) };
};
