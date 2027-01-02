// A game around components under test.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TooltipProvider } from "../common/Tooltip";
import {
  GameContext,
  type GameContextValue,
} from "../../contexts/game.context";
import {
  VoiceContext,
  type VoiceContextValue,
} from "../../contexts/voice.context";
import { QUIET_VOICE, type VoiceView } from "../../utils/poker/tableVoice";
import { type DeskView, QUIET_DESK } from "../../utils/poker/voiceDesk";

const noop = () => {};

/** What a voice has made of things: `voice` is part of the desk's view. */
export type SampleVoice = Partial<Omit<VoiceContextValue, "view">> & {
  view?: Partial<Omit<DeskView, "voice">>;
  voice?: Partial<VoiceView>;
};

export function renderGame(
  node: ReactNode,
  game: Partial<GameContextValue>,
  { view, voice, ...rest }: SampleVoice = {},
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
  const voiceValue: VoiceContextValue = {
    status: "off",
    isMuted: false,
    turnOn: noop,
    turnOff: noop,
    retry: noop,
    key: noop,
    askAmount: noop,
    closeAmount: noop,
    startCheck: noop,
    closeCheck: noop,
    ...rest,
    view: { ...QUIET_DESK, ...view, voice: { ...QUIET_VOICE, ...voice } },
  };
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <GameContext.Provider value={value}>
        <VoiceContext.Provider value={voiceValue}>{node}</VoiceContext.Provider>
      </GameContext.Provider>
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
      ([button]) =>
        (/<button[^>]* disabled=""/.test(button) ? "(off) " : "") +
        (words(button) || (/aria-label="([^"]*)"/.exec(button)?.[1] ?? "")),
    ),
  };
}
