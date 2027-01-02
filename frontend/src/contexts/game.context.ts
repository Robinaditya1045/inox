import { createContext } from "react";
import type { GameOver, GameSocketStatus } from "../services/game/gameSocket";
import type { GameAction, GameState, HostCommand } from "../types/game";
import type { HowSaid, MoveSource } from "../utils/poker/moves";
import type { PendingMove } from "../utils/poker/outbox";
import type { VoiceCount } from "../utils/poker/tableVoice";

export interface GameContextValue {
  /** Null until the table has answered for the first time. */
  state: GameState | null;
  /** performance.now() when it came, which its remaining times count from. */
  at: number;
  status: GameSocketStatus;
  /** Set once there is no coming back: not a member any more, or no such table. */
  closed: GameOver | null;
  /** My move until it is on the table. */
  pending: PendingMove | null;
  /** What happened, in words, the newest last. */
  log: { id: number; text: string }[];
  act: (action: GameAction, source: MoveSource, how?: HowSaid) => void;
  /** Yes or no to a move that asks, or that is about to go. */
  confirm: () => void;
  cancel: () => void;
  /** Keep a move that is about to go while I speak, and let it go after all. */
  hold: () => void;
  release: () => void;
  /** `post` pays the big blind at once rather than waiting for it. */
  sit: (seat: number, post: boolean) => void;
  stand: () => void;
  sitOut: (out: boolean, post: boolean) => void;
  topUp: () => void;
  /** Turn up my cards after a hand. */
  show: () => void;
  /** I am in the middle of a command, and the clock is running out. */
  speaking: () => void;
  /** What became of something I said. */
  countVoice: (what: VoiceCount) => void;
  host: (command: HostCommand, userId?: string) => void;
}

export const GameContext = createContext<GameContextValue | null>(null);
