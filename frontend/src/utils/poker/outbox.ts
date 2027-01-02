import type { GameAction, GameRejected, GameState } from "../../types/game";
import { type HowSaid, type MoveSource, myTurn, weigh } from "./moves";

const REPEAT_MS = 2000;
/** How long a move about to go waits for its player to finish speaking. */
const LONGEST_HOLD_MS = 2000;

/** My move on its way to the table. */
export interface PendingMove {
  action: GameAction;
  hand: number;
  turn: number;
  source: MoveSource;
  /** About to go, waiting for a yes, or gone and not yet on the table */
  mode: "pause" | "ask" | "sent";
  /** With "pause": how long it waits */
  ms?: number;
  /** With "ask" */
  question?: string;
  /** The question is only whether my words were heard right */
  isCheck?: true;
}

interface OutboxOptions {
  /** False if there is no connection */
  send: (payload: unknown) => boolean;
  onChange: (pending: PendingMove | null) => void;
}

/**
 * Holds the one move I am making, and sends it until the table shows that it counted. The
 * hand and turn in it say which decision it is for, so a repeat does nothing and a late
 * one never becomes an answer to the next question.
 */
export class Outbox {
  pending: PendingMove | null = null;
  private state: GameState | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private resend = false;
  /** With a move about to go: when it does, or if it is held, how long it has left */
  private goesAt = 0;
  private heldMs: number | null = null;
  private readonly options: OutboxOptions;

  constructor(options: OutboxOptions) {
    this.options = options;
  }

  act(action: GameAction, source: MoveSource, how?: HowSaid): void {
    const turn = myTurn(this.state);
    if (!turn || this.state?.frozen || this.pending?.mode === "sent") return;
    const next = { action, hand: turn.hand, turn: turn.turn, source };
    const weighed = weigh(action, turn, source, how);
    switch (weighed.do) {
      case "send":
        this.deliver(next);
        break;
      case "ask": {
        const { question, isCheck } = weighed;
        this.set({
          ...next,
          mode: "ask",
          question,
          ...(isCheck && { isCheck }),
        });
        break;
      }
      case "pause":
        this.set({ ...next, mode: "pause", ms: weighed.ms });
        this.goIn(weighed.ms);
    }
  }

  /** I am speaking, and it may be a "no". A move about to go waits, but not for long. */
  hold(): void {
    if (this.pending?.mode !== "pause" || this.heldMs !== null) return;
    if (this.timer) clearTimeout(this.timer);
    this.heldMs = Math.max(this.goesAt - Date.now(), 0);
    this.timer = setTimeout(() => this.release(), LONGEST_HOLD_MS);
  }

  /** It wasn't, so the move goes after the rest of its pause. */
  release(): void {
    if (this.pending?.mode === "pause" && this.heldMs !== null) {
      this.goIn(this.heldMs);
    }
  }

  confirm(): void {
    if (this.pending && this.pending.mode !== "sent")
      this.deliver(this.pending);
  }

  cancel(): void {
    if (this.pending?.mode !== "sent") this.set(null);
  }

  /** The table as it is now. */
  shown(state: GameState): void {
    this.state = state;
    const { pending } = this;
    const sameTurn =
      state.hand?.number === pending?.hand &&
      state.hand?.turn === pending?.turn;
    if (pending && !sameTurn) this.set(null);
    if (this.resend && !state.frozen) {
      this.resend = false;
      if (this.pending?.mode === "sent") this.transmit();
    }
  }

  /** There is a new connection. Its first table says whether the move got through. */
  reconnected(): void {
    this.resend = true;
  }

  /** True if the player should be told, false if it was about a turn that has passed. */
  refused({ hand, turn }: GameRejected): boolean {
    const { pending } = this;
    if (pending?.hand !== hand || pending?.turn !== turn) return false;
    this.set(null);
    return true;
  }

  stop(): void {
    this.set(null);
  }

  private goIn(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.heldMs = null;
    this.goesAt = Date.now() + ms;
    this.timer = setTimeout(() => this.confirm(), ms);
  }

  private deliver(move: Omit<PendingMove, "mode">): void {
    const { action, hand, turn, source } = move;
    this.set({ action, hand, turn, source, mode: "sent" });
    this.transmit();
  }

  private transmit(): void {
    const { pending } = this;
    if (!pending) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.transmit(), REPEAT_MS);
    // After a restart the table refuses everything until the players are back.
    if (this.state?.frozen) return;
    const { hand, turn, action } = pending;
    this.options.send({ hand, turn, action: action.kind, to: action.to });
  }

  private set(pending: PendingMove | null): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.heldMs = null;
    if (this.pending === pending) return;
    this.pending = pending;
    this.options.onChange(pending);
  }
}
