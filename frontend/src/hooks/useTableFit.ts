import { useCallback, useState } from "react";
import { fitTable } from "../utils/poker/seats";

/** Measures the room there is for the table, and says how to draw it there. */
export const useTableFit = () => {
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      setRoom((old) => (old.w === w && old.h === h ? old : { w, h }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, isMeasured: room.w > 0, ...fitTable(room.w, room.h) };
};
