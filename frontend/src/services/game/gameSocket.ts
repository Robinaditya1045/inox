import type { GameRejected, GameState } from "../../types/game";
import { logger } from "../../utils/logger";

/** "lost" from the first failure until a connection is open again. */
export type GameSocketStatus = "connecting" | "open" | "lost";

/** Why a table has closed its door for good. */
export type GameOver = "removed" | "gone";

interface GameSocketOptions {
  /** The address, given the mark of the newest table this page has shown. */
  url: (seen: string) => string;
  onState: (state: GameState) => void;
  onRejected: (rejected: GameRejected) => void;
  onStatus: (status: GameSocketStatus) => void;
  onClosed: (why: GameOver) => void;
  /** For tests */
  open?: (url: string) => WebSocket;
}

// The server closes with these when coming back would change nothing.
const REASONS: Record<number, GameOver> = { 4001: "removed", 4004: "gone" };

const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 5000;
// The server sends something every 5 seconds: two of those, and a little.
const SILENCE_MS = 11_000;

/**
 * The connection to one table. Unlike the room's socket it never gives up, because a turn
 * is running out while it is gone, and it notices a dead connection in seconds.
 */
export class GameSocket {
  private readonly options: GameSocketOptions;
  private socket: WebSocket | null = null;
  private isOpen = false;
  private stopped = true;
  private status: GameSocketStatus | null = null;
  private tries = 0;
  private seen = "";
  private shown = 0;
  private heardAt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private silence: ReturnType<typeof setTimeout> | null = null;

  constructor(options: GameSocketOptions) {
    this.options = options;
  }

  start(): void {
    this.stopped = false;
    this.setStatus("connecting");
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.letGo();
  }

  /** False if there is no connection to send it on. */
  send(type: string, payload?: unknown): boolean {
    if (!this.socket || !this.isOpen) return false;
    this.socket.send(JSON.stringify({ type, payload }));
    return true;
  }

  /**
   * For when the browser is back online or the page back on screen: either may have taken
   * the connection with it without a word, and stretched the wait for the next try.
   */
  nudge(): void {
    if (this.stopped) return;
    if (this.socket && Date.now() - this.heardAt < SILENCE_MS) return;
    this.tries = 0;
    if (this.socket) this.setStatus("lost");
    this.connect();
  }

  private connect(): void {
    this.letGo();
    const open = this.options.open ?? ((url) => new WebSocket(url));
    const socket = open(this.options.url(this.seen));
    this.socket = socket;
    this.shown = 0;
    this.heard();

    socket.onopen = () => {
      this.isOpen = true;
      this.heard();
      this.setStatus("open");
    };
    socket.onmessage = (event) => {
      this.heard();
      this.read(String(event.data));
    };
    socket.onclose = (event) => {
      const why = REASONS[event.code];
      if (why) {
        this.stop();
        this.options.onClosed(why);
        return;
      }
      this.lose();
    };
  }

  private read(text: string): void {
    let message: { type: string; payload?: unknown };
    try {
      message = JSON.parse(text);
    } catch {
      logger.warn("GameSocket: can't read a message");
      return;
    }
    switch (message.type) {
      case "GAME_BEAT":
        this.send("GAME_BEAT");
        break;
      case "GAME_REJECTED":
        this.options.onRejected(message.payload as GameRejected);
        break;
      case "GAME_STATE": {
        const state = message.payload as GameState;
        if (state.n <= this.shown) return;
        this.shown = state.n;
        this.seen = state.mark;
        // Only now is it worth trying quickly again: a server in trouble may open
        // connections and drop them.
        this.tries = 0;
        this.options.onState(state);
      }
    }
  }

  private heard(): void {
    this.heardAt = Date.now();
    if (this.silence) clearTimeout(this.silence);
    this.silence = setTimeout(() => {
      logger.info("GameSocket: the connection went silent");
      this.lose();
    }, SILENCE_MS);
  }

  private lose(): void {
    this.letGo();
    this.setStatus("lost");
    const wait = Math.min(FIRST_WAIT_MS * 2 ** this.tries, LONGEST_WAIT_MS);
    this.tries++;
    // A restart drops everybody at once. They shouldn't all come back at once.
    this.retry = setTimeout(
      () => this.connect(),
      wait * (1 - 0.3 * Math.random()),
    );
  }

  private letGo(): void {
    if (this.retry) clearTimeout(this.retry);
    if (this.silence) clearTimeout(this.silence);
    this.retry = this.silence = null;
    this.isOpen = false;
    const old = this.socket;
    this.socket = null;
    if (!old) return;
    old.onopen = old.onmessage = old.onclose = null;
    old.close();
  }

  private setStatus(status: GameSocketStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatus(status);
  }
}
