const LONGEST_HOLD_MS = 2000;

/**
 * A moment to take something back. It can be held while somebody speaks, in case they say
 * "no", but not for long: in a room people always talk.
 */
export class Pause {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private then: () => void = () => {};
  private endsAt = 0;
  /** What is left of it, while it is held */
  private heldMs: number | null = null;

  get isRunning(): boolean {
    return this.timer !== null;
  }

  start(ms: number, then: () => void): void {
    this.stop();
    this.then = then;
    this.run(ms);
  }

  hold(): void {
    if (!this.timer || this.heldMs !== null) return;
    clearTimeout(this.timer);
    this.heldMs = Math.max(this.endsAt - Date.now(), 0);
    this.timer = setTimeout(() => this.release(), LONGEST_HOLD_MS);
  }

  release(): void {
    const ms = this.heldMs;
    if (!this.timer || ms === null) return;
    clearTimeout(this.timer);
    this.heldMs = null;
    this.run(ms);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.heldMs = null;
  }

  private run(ms: number): void {
    this.endsAt = Date.now() + ms;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.then();
    }, ms);
  }
}
