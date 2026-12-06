// The values a frame's recorder remembers (`rememberedValues` in `src/mask/mask.ts`), read by the recorder of a parent of the
// same origin, which measures that frame's fields for a screenshot (`findInFrame` in `src/screenshots/fields.ts`): a chip typed in
// the frame, once its field is empty, is known to the frame's recorder alone. The recorders of one extension share an
// isolated world, a global object in each frame that the page's own scripts never see: the parent reads the frame's
// through its window (measured in Chromium: the page's `contentWindow` shows nothing of it). A `CustomEvent` or a
// `postMessage` would hand the values to the page.
import { rememberedValues } from "../mask/mask.ts";

const KEY = "stepcaptureRemembered";

/** Lets the recorder of a parent of the same origin read what this frame's recorder remembers. */
export function shareRemembered(): void {
  Reflect.set(globalThis, KEY, (): [string, boolean][] => Array.from(rememberedValues()));
}

/**
 * Adds to `into` the values the recorder of the frame showing `view` remembers; nothing when that frame has no
 * recorder yet or answers something else.
 */
export function rememberedIn(view: Window | null, into: Map<string, boolean>): void {
  if (view === null) {
    return;
  }
  try {
    const read: unknown = Reflect.get(view, KEY);
    const pairs: unknown = typeof read === "function" ? read() : null;
    if (!Array.isArray(pairs)) {
      return;
    }
    for (const pair of pairs as unknown[]) {
      if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "boolean") {
        into.set(pair[0], into.get(pair[0]) === true || pair[1]);
      }
    }
  } catch {
    // A frame that navigated to another origin meanwhile.
  }
}
