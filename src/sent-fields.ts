// The fields a typed field's step carries (`fields` on the `step` request, `src/content.ts`), measured as the field
// was left: the page often changes right after, by the Enter or the click that left it, and the capture may still
// show the page as it was. The service worker draws them on the step's screenshot whatever the page shows by then
// (`coversOf` in `src/covers.ts`), so a page that changed before the capture showed a grey box where the field was
// (#36). Each field sent is kept here with the node that showed it, and the capture drops it only once the image
// cannot show that node: it left the document and a frame drawn without it was painted at least `RECENT_MS` before
// the capture started, as a capture copies the last frame painted, which lags behind by a frame or two. Or the page
// that sent it was replaced by a document whose first content was painted as long before. A node hidden rather than
// removed, a removal painted late (a page whose script holds the main thread), a document restored from the
// back-forward cache or shown from a prerender keep their covers: a box in the wrong place is the safe side.
import { RECENT_MS } from "./scrolled.ts";

// A capture waits its turn behind the steps before it: past this, a report is no longer followed, and kept whole.
const KEEP_MS = 15_000;
const MAX_SENT = 8;

interface Sent {
  readonly at: number;
  readonly sources: readonly Node[];
  /** The sources seen gone, by index, and when a frame without them was painted, once it was. */
  readonly seenGone: Set<number>;
  readonly paintedGone: Map<number, number>;
}

const sent = new Map<string, Sent>();
let observer: MutationObserver | null = null;
let made = 0;
// Names this document in the keys it gives: a key of another names a report sent by an earlier document of the frame.
const DOCUMENT = Math.random().toString(36).slice(2);
// Set when this document is shown from the back-forward cache: its first paint then says nothing of what was shown.
let restored = false;

/** Whether `node` is out of the page: out of its document, or in a frame no longer in its parent. */
function gone(node: Node): boolean {
  let current: Node | null = node;
  while (current !== null) {
    const view: Window | null = current.ownerDocument?.defaultView ?? null;
    if (!current.isConnected || view === null) {
      return true;
    }
    current = view === globalThis.window ? null : view.frameElement;
  }
  return false;
}

/** Calls `then` with the time once a frame drawn after this moment was produced: the second animation frame from now. */
function afterPaint(then: (at: number) => void): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      then(Date.now());
    });
  });
}

function check(): void {
  const now = Date.now();
  for (const [key, entry] of sent) {
    if (now - entry.at > KEEP_MS) {
      sent.delete(key);
      continue;
    }
    entry.sources.forEach((source, index) => {
      if (!entry.seenGone.has(index) && gone(source)) {
        entry.seenGone.add(index);
        afterPaint((at) => {
          entry.paintedGone.set(index, at);
        });
      }
    });
  }
  if (sent.size === 0) {
    observer?.disconnect();
    observer = null;
  }
}

/** Keeps the nodes of a report sent with a step, one per field, and names it for the capture's questions. */
export function keepSent(sources: readonly Node[]): string {
  made += 1;
  const key = `${DOCUMENT}:${String(made)}`;
  sent.set(key, { at: Date.now(), sources, seenGone: new Set(), paintedGone: new Map() });
  for (const oldest of sent.keys()) {
    if (sent.size <= MAX_SENT) {
      break;
    }
    sent.delete(oldest);
  }
  if (observer === null) {
    observer = new MutationObserver(check);
    observer.observe(document, { childList: true, subtree: true });
  }
  return key;
}

/** When this document's first content was painted, as a time of `Date.now`; `null` when that says nothing sure. */
function firstShownAt(): number | null {
  const [navigation] = performance.getEntriesByType("navigation");
  const activation: unknown =
    navigation === undefined ? undefined : Reflect.get(navigation, "activationStart");
  if (restored || (typeof activation === "number" && activation > 0)) {
    return null;
  }
  const [paint] = performance.getEntriesByName("first-contentful-paint");
  return paint === undefined ? null : performance.timeOrigin + paint.startTime;
}

/** Of a report's fields, by index, those whose node left the page, and those a capture cannot show. */
export interface Gone {
  readonly removed: number[];
  readonly gone: number[];
}

/**
 * Of the fields of report `key`, those whose node left the page by now, and those a capture started at `since` (a
 * time of `Date.now`) cannot show: every one when the report came from an earlier document of this frame, whose
 * successor was painted long enough before.
 */
export function goneBefore(key: string, count: number, since: number): Gone {
  const entry = sent.get(key);
  if (entry === undefined) {
    // A report of this document no longer followed is kept whole.
    if (key.startsWith(`${DOCUMENT}:`)) {
      return { removed: [], gone: [] };
    }
    const all = Array.from({ length: count }, (_, index) => index);
    const shown = firstShownAt();
    return { removed: all, gone: shown !== null && shown < since - RECENT_MS ? all : [] };
  }
  check();
  return {
    removed: [...entry.seenGone],
    gone: [...entry.paintedGone].filter(([, at]) => at < since - RECENT_MS).map(([index]) => index),
  };
}

addEventListener("pageshow", (event) => {
  if (Reflect.get(event, "persisted") === true) {
    restored = true;
  }
});
