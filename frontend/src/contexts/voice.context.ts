import { createContext } from "react";
import type { DeskView } from "../utils/poker/voiceDesk";
import type { VoiceStatus } from "../utils/poker/voiceStatus";

/** Playing by voice at this table. */
export interface VoiceContextValue {
  status: VoiceStatus;
  view: DeskView;
  /** Muted in the call, so that only the talk key is heard */
  isMuted: boolean;
  turnOn: () => void;
  turnOff: () => void;
  /** After something went wrong */
  retry: () => void;
  /** The talk key, or the button for it, goes down or up. */
  key: (isDown: boolean) => void;
  /** The raise panel opens or closes, so an amount can be said. */
  askAmount: () => void;
  closeAmount: () => void;
  startCheck: () => void;
  closeCheck: () => void;
}

export const VoiceContext = createContext<VoiceContextValue | null>(null);
