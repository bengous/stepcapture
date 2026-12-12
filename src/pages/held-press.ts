// What is drawn anew under the tester's press: Chromium sends no click once the element pressed is gone, so what
// changes while the tester holds a button down is drawn once the press and its click are over.

/**
 * How long a redraw asked while the press holds waits for the release: a release the page never hears (let go in
 * another window) would leave it showing an older recording. Counted from the first redraw held.
 */
const PRESS_DRAW_WAIT_MS = 1000;

/** A redraw held while the tester presses what it would draw again: `press`, `release`, and `draw` for each change. */
export class PressHold {
  readonly #waitMs: number;
  #held = false;
  #redraw: (() => void) | null = null;
  #wait: ReturnType<typeof setTimeout> | undefined;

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
    const redraw = this.#redraw;
    this.#redraw = null;
    if (redraw !== null) {
      // After the click: the browser sends it in the same task as the release.
      setTimeout(redraw, 0);
    }
  }

  /** Draws at once, or, while pressed, keeps the last redraw asked for the release. */
  draw(redraw: () => void): void {
    if (!this.#held) {
      redraw();
      return;
    }
    this.#redraw = redraw;
    this.#wait ??= setTimeout(() => {
      this.release();
    }, this.#waitMs);
  }
}

/**
 * Holds the redraws of `list` while the tester presses one of its buttons: the main mouse button, or Space on a button,
 * which clicks on its release.
 */
export function heldList(list: HTMLElement): PressHold {
  const hold = new PressHold();
  list.addEventListener("pointerdown", (event) => {
    if (event.button === 0) {
      hold.press();
    }
  });
  list.addEventListener("keydown", (event) => {
    if (event.key === " " && !event.repeat && event.target instanceof HTMLButtonElement) {
      hold.press();
    }
  });
  for (const type of ["pointerup", "pointercancel"]) {
    document.addEventListener(type, () => {
      hold.release();
    });
  }
  document.addEventListener("keyup", (event) => {
    if (event.key === " ") {
      hold.release();
    }
  });
  return hold;
}
