// A game around components under test.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TooltipProvider } from "../common/Tooltip";
import {
  GameContext,
  type GameContextValue,
} from "../../contexts/game.context";

const noop = () => {};

export function renderGame(
  node: ReactNode,
  game: Partial<GameContextValue>,
): { html: string; text: string; buttons: string[] } {
  const value: GameContextValue = {
    state: null,
    at: performance.now(),
    status: "open",
    closed: null,
    pending: null,
    log: [],
    act: noop,
    confirm: noop,
    cancel: noop,
    hold: noop,
    release: noop,
    sit: noop,
    stand: noop,
    sitOut: noop,
    topUp: noop,
    show: noop,
    speaking: noop,
    countVoice: noop,
    host: noop,
    ...game,
  };
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <GameContext.Provider value={value}>{node}</GameContext.Provider>
    </TooltipProvider>,
  );
  const words = (part: string) =>
    part
      .replace(/<[^>]*>/g, " ")
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  return {
    html,
    text: words(html),
    buttons: [...html.matchAll(/<button[^>]*>.*?<\/button>/g)].map(
      (m) =>
        (/<button[^>]* disabled=""/.test(m[0]) ? "(off) " : "") + words(m[0]),
    ),
  };
}
