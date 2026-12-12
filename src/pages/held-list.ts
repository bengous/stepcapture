import { PressHold } from "./held-press.ts";

/**
 * Holds the redraws of `list` while the tester presses one of its buttons: the main mouse button, or Space on a button,
 * which clicks on its release. Another mouse button clicks nothing there, and its release may never come.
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
