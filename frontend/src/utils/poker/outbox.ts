import type { GameAction, GameRejected, GameState } from "../../types/game";
import { type MoveSource, myTurn, weigh } from "./moves";

const REPEAT_MS = 2000;

/** My move on its way to the table. */
export interface PendingMove {
  action: GameAction;
  hand: number;
  turn: number;
  /** About to go, waiting for a yes, or gone and not yet on the table */
  mode: "pause" | "ask" | "sent";
  /** With "pause": how long it waits */
  ms?: number;
  /** With "ask" */
  question?: string;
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
  private readonly options: OutboxOptions;

  constructor(options: OutboxOptions) {
    this.options = options;
  }

  act(action: GameAction, source: MoveSource): void {
    const turn = myTurn(this.state);
    if (!turn || this.state?.frozen || this.pending?.mode === "sent") return;
    const next = { action, hand: turn.hand, turn: turn.turn };
    const weighed = weigh(action, turn, source);
    switch (weighed.do) {
      case "send":
        this.deliver(next);
        break;
      case "ask":
        this.set({ ...next, mode: "ask", question: weighed.question });
        break;
      case "pause":
        this.set({ ...next, mode: "pause", ms: weighed.ms });
        this.timer = setTimeout(() => this.confirm(), weighed.ms);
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

  private deliver({ action, hand, turn }: Omit<PendingMove, "mode">): void {
    this.set({ action, hand, turn, mode: "sent" });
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
    if (this.pending === pending) return;
    this.pending = pending;
    this.options.onChange(pending);
  }
}
