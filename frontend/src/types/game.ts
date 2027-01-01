// What the games program (backend/internal/game) sends. Chips are whole numbers and
// seats count from 0.

import type { RoomRole } from "./room";

/** Rank and suit: "Ks", "Th", "2c". */
export type CardName = string;

export type Street = "preflop" | "flop" | "turn" | "river";

export type MoveKind =
  | "ante"
  | "small"
  | "big"
  | "post"
  | "fold"
  | "check"
  | "call"
  | "bet"
  | "raise";

/** What a player can ask for. "bet" and "raise" mean the same: make my bet `to` in all. */
export type ActionKind = "fold" | "check" | "call" | "bet" | "raise" | "all-in";

export interface GameAction {
  kind: ActionKind;
  /** Only for a bet or raise */
  to?: number;
}

/** Times are in seconds. */
export interface TableSettings {
  seats: number;
  /** The big blind is always twice this. */
  small: number;
  ante: number;
  /** Chips everyone begins with, and tops up to */
  start: number;
  rebuys: boolean;
  /** The host lets each person sit, at a private table */
  approve: boolean;
  act: number;
  /** Extra time for each person and session */
  bank: number;
  pause: number;
}

export interface GamePerson {
  id: string;
  name: string;
  avatar?: string;
}

export interface SeatState extends GamePerson {
  chips: number;
  /** Connected */
  here: boolean;
  /** Sitting out */
  out: boolean;
  /** Has to post a big blind, or wait for it */
  owes: boolean;
  leaving: boolean;
  top_up: boolean;
}

export interface GameMove {
  seat: number;
  street: Street;
  kind: MoveKind;
  /** Chips it cost */
  amount: number;
  /** Their bet this round after it */
  to: number;
  all_in: boolean;
}

export interface GameWin {
  seat: number;
  amount: number;
}

export interface GamePot {
  amount: number;
  seats: number[];
  wins: GameWin[];
  /** The winning hand, or empty if nobody had to show one */
  name: string;
}

export interface HandPlayer {
  id: string;
  name: string;
  seat: number;
  stack: number;
  bet: number;
  in: number;
  folded: boolean;
}

export interface HandState {
  number: number;
  /** Which decision is waited for, to say so in an answer */
  turn: number;
  /** The seat that has to decide, or -1 */
  actor: number;
  stakes: { small: number; big: number; ante: number };
  button: number;
  players: HandPlayer[];
  street: Street;
  stage: "betting" | "dealing" | "over";
  board: CardName[];
  bet: number;
  face_up: boolean;
  pots: GamePot[];
  /** Chips nobody matched, back with whoever bet them */
  returned: GameWin | null;
  shown: number[];
  moves: GameMove[];
  /** Only the cards this person may see, by seat */
  cards: Record<string, [CardName, CardName]>;
  /** What those cards make */
  names: Record<string, string>;
}

export interface MoveOptions {
  check: boolean;
  /** Chips it costs, 0 when there is nothing to call */
  call: number;
  /** The smallest and largest bet in all, or 0 when raising isn't possible */
  min: number;
  max: number;
  half: number;
  pot: number;
  triple: number;
}

export interface Standing {
  user: string;
  name: string;
  /** -1 once they have got up */
  seat: number;
  /** Every chip they were given */
  taken: number;
  chips: number;
  hands: number;
}

export interface Standings {
  id: string;
  hands: number;
  players: Standing[];
}

export interface GameState {
  /** Counts what this connection is sent */
  n: number;
  id: string;
  name: string;
  settings: TableSettings;
  /** From the next hand on */
  next_settings: TableSettings | null;
  running: boolean;
  ending: boolean;
  /** Why no hand is coming */
  waiting: "players" | "host" | "";
  session: Standings | null;
  last_session: Standings | null;
  seats: (SeatState | null)[];
  queue: (GamePerson & { seat: number; left_ms: number })[];
  /** Only for whoever can let them sit */
  asking: (GamePerson & { seat: number })[];
  watching: number;
  hand: HandState | null;
  /** The number of the last hand, if it was called off */
  cancelled: number;
  clock: {
    seat: number;
    left_ms: number;
    /** What left_ms began at */
    of_ms: number;
    bank_ms: number;
  } | null;
  /** Until the next hand */
  next_ms: number | null;
  /** The clock waits for these people after a restart */
  frozen: { left_ms: number; missing: string[] } | null;
  me: {
    id: string;
    seat: number;
    role: RoomRole;
    host: boolean;
    /** Runs the table while no host is here */
    stands_in: boolean;
    asking: boolean;
    options: MoveOptions | null;
    can_show: boolean;
    can_top_up: boolean;
  };
  /** Given back on reconnecting, so that an old copy of the table is noticed */
  mark: string;
}

export interface GameRejected {
  /** The type of message that was refused */
  for: string;
  hand?: number;
  turn?: number;
  code: string;
  message: string;
}

export type HostCommand =
  "start" | "pause" | "end" | "approve" | "decline" | "stand";

/** A table in the list of them. */
export interface TableInfo {
  id: string;
  name: string;
  is_private: boolean;
  owner_id: string;
  /** Missing for somebody who isn't a member */
  role?: RoomRole;
  settings: TableSettings;
  players: GamePerson[];
  /** The number of the hand being played */
  hand: number;
  playing: boolean;
}

export interface PastHand {
  number: number;
  session: string;
  stakes: { small: number; big: number; ante: number };
  button: number;
  board: CardName[];
  pots: GamePot[];
  moves: GameMove[];
  started_at: string;
  ended_at: string;
  players: {
    seat: number;
    /** Empty once the account is gone */
    id: string;
    name: string;
    /** Your own, or ones that were shown */
    cards: [CardName, CardName] | null;
    shown: boolean;
    before: number;
    after: number;
  }[];
}

export interface PastSession {
  id: string;
  /** Missing once the table is deleted */
  room_id?: string;
  name: string;
  hands: number;
  started_at: string;
  ended_at: string;
  /** Whoever won most first */
  players: {
    id: string;
    name: string;
    taken: number;
    chips: number;
    hands: number;
  }[];
}
