// What is drawn anew under the tester's press: Chromium sends no click once the element pressed is gone, so what
// changes while the tester holds a button down is drawn once the press and its click are over.

/**
 * How long a redraw asked while the press holds waits for the release: a release the page never hears (let go in
 * another window) would leave it showing an older recording. Counted from the first redraw held.
 */
const PRESS_DRAW_WAIT_MS = 1000;

/**
 * A redraw held while the tester presses what it would draw again: `press`, `release`, and `draw` for each change. A
 * press whose element was taken off ends with `drop`: what it kept is forgotten, and the next `draw` draws at once.
 */
export class PressHold {
  readonly #waitMs: number;
  #held = false;
  #redraw: (() => void) | null = null;
  #wait: ReturnType<typeof setTimeout> | undefined;
  #afterClick: ReturnType<typeof setTimeout> | undefined;

  constructor(waitMs = PRESS_DRAW_WAIT_MS) {
    this.#waitMs = waitMs;
  }

  press(): void {
    this.#held = true;
  }

  release(): void {
    this.#held = false;
    clearTimeout(this.#wait);
    this.#wait = undefined;
    if (this.#redraw !== null) {
      // After the click: the browser sends it in the same task as the release.
      this.#afterClick ??= setTimeout(() => {
        this.#drawKept();
      }, 0);
    }
  }

  drop(): void {
    this.#held = false;
    clearTimeout(this.#wait);
    clearTimeout(this.#afterClick);
    this.#wait = undefined;
    this.#afterClick = undefined;
    this.#redraw = null;
  }

  /** Draws at once, or, while pressed and until the click that ends it, keeps the last redraw asked. */
  draw(redraw: () => void): void {
    if (!this.#held && this.#afterClick === undefined) {
      redraw();
      return;
    }
    this.#redraw = redraw;
    if (this.#held) {
      this.#wait ??= setTimeout(() => {
        this.release();
      }, this.#waitMs);
    }
  }

  #drawKept(): void {
    this.#afterClick = undefined;
    const redraw = this.#redraw;
    this.#redraw = null;
    redraw?.();
  }
}
