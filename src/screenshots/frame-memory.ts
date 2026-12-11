// The values a frame's recorder remembers (`rememberedValues` in `src/mask/mask.ts`), read by the recorders of the other
// frames of its origin (`rememberedAround`): what is typed in a frame, a chip once its field is empty or the text of an
// editor's frame, is known to that frame's recorder alone, and the page around it, or a frame within it, may show it
// again. The same values are masked in the text export (`maskingAlso` in `src/mask/mask.ts`) and covered in the
// screenshots (`fieldsReport` in `src/screenshots/fields-report.ts`). The recorders of one extension share an isolated world, a
// global object in each frame that the page's own scripts never see: one reads another's through its window
// (measured in Chromium: the page's `contentWindow` shows nothing of it). A `CustomEvent` or a `postMessage` would
// hand the values to the page.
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
    // oxlint-disable-next-line typescript/no-unsafe-call -- what it answers is checked below, as unknown.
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

// Past this depth of frames, a page is not read further.
const MAX_DEPTH = 8;

/** Whether this frame may read `view`: one of its origin. */
function readable(view: Window): boolean {
  try {
    void view.location.href;
    return true;
  } catch {
    return false;
  }
}

function collect(view: Window, into: Map<string, boolean>, depth: number): void {
  rememberedIn(view, into);
  if (depth >= MAX_DEPTH) {
    return;
  }
  for (let index = 0; index < view.frames.length; index += 1) {
    const frame = view.frames[index];
    if (frame !== undefined && readable(frame)) {
      collect(frame, into, depth + 1);
    }
  }
}

/**
 * What the recorders of the frames of this one's origin remember, read from the outermost frame of its origin around
 * it down through every frame of that origin within it: a text typed in an editor's frame that its page repeats, or
 * a value typed in the page that a frame repeats, is masked in the text of a step either side.
 */
export function rememberedAround(view: Window = globalThis.window): Map<string, boolean> {
  let outer = view;
  for (
    let depth = 0;
    depth < MAX_DEPTH && outer.parent !== outer && readable(outer.parent);
    depth += 1
  ) {
    outer = outer.parent;
  }
  // This recorder's own values, even before it shares them or where its own window cannot be read back.
  const into = new Map(view === globalThis.window ? rememberedValues() : []);
  collect(outer, into, 0);
  return into;
}
