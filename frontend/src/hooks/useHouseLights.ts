import { useCallback, useLayoutEffect, useState } from "react";

export type HouseLights = "up" | "down";

/** The colour of the browser's own bars: --color-canvas in each light, and what
    index.html asks for in the app. Written out, because read from the page it
    would still be on its way from one to the other. */
const BAR_COLOR = { up: "#e2e4e6", down: "#0e0f10", app: "#08090a" };

const colorBars = (color: string) =>
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", color);

/** Back to the app's own colours, which are always the dark ones. */
export const resetHouseLights = () => {
  delete document.documentElement.dataset.lights;
  colorBars(BAR_COLOR.app);
};

/**
 * The landing page's lighting: lit, brushed steel with the lights up, the app's
 * own graphite with them down. It follows the visitor's system setting until
 * they press play or use the switch. The colours live in theme.css under
 * data-lights, which only this page sets; index.html sets it too, before the
 * first paint, so keep the two in agreement.
 */
export const useHouseLights = () => {
  const [lights, setLights] = useState<HouseLights>(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches ? "down" : "up",
  );

  useLayoutEffect(() => {
    document.documentElement.dataset.lights = lights;
    colorBars(BAR_COLOR[lights]);
  }, [lights]);

  useLayoutEffect(() => resetHouseLights, []);

  const dim = useCallback(() => setLights("down"), []);
  const toggle = useCallback(
    () => setLights((now) => (now === "up" ? "down" : "up")),
    [],
  );

  return { lights, dim, toggle };
};
