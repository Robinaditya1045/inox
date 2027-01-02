/** Longer than the second press of a double press, and than it takes to look again. */
const SETTLES_MS = 400;

/**
 * Tells a press meant for these buttons from one that was on its way to the ones they
 * replaced. All of them swap in the same place, some at a moment nobody chooses, and a
 * double press on "All in" must not also answer "Yes".
 */
export class PressGuard {
  private shown: string | null = null;
  private since = Infinity;

  /**
   * The words on the buttons, and whose or which turn's they are. True if that is new;
   * amounts may change freely.
   */
  show(words: string[], now: number, what = ""): boolean {
    const shown = [what, ...words.map((w) => w.replace(/[\d,]+/g, "#"))].join(
      "\n",
    );
    if (shown === this.shown) return false;
    this.shown = shown;
    this.since = now;
    return true;
  }

  accepts(now: number): boolean {
    return now - this.since >= SETTLES_MS;
  }
}
