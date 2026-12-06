// Where the page and its scrolling boxes were scrolled to in the frames the browser may still be showing. A capture
// copies the last frame painted, which can lag behind a scroll the page or the tester just made: the layout then
// measures fields where the image does not show them yet. The positions the scroll events saw recently are kept, for
// the document and for each box that scrolled, so that a report covers each field at every position a painted frame
// may hold (`src/screenshots/fields-report.ts`).
import { listen } from "../recorder/listen.ts";

interface Seen {
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

// A painted frame is not older than this: a capture follows its measure within one or two frames.
const RECENT_MS = 300;
// Positions kept at most for one scroller, against a page that scrolls without end.
const MAX_SEEN = 64;
// Scrolling boxes followed at most: the one noted longest ago is forgotten first.
const MAX_SCROLLERS = 256;

/** How far a scroll moved a field, in CSS pixels. */
export interface Shift {
  readonly x: number;
  readonly y: number;
}

type Scroller = Document | Element;

const seen = new Map<Scroller, Seen[]>();

function positionOf(scroller: Scroller): Shift {
  return scroller === document
    ? { x: scrollX, y: scrollY }
    : { x: (scroller as Element).scrollLeft, y: (scroller as Element).scrollTop };
}

function note(scroller: Scroller): void {
  const now = performance.now();
  // A box first seen scrolling stood at its start before: no frame painted since it was made shows it elsewhere.
  const before =
    seen.get(scroller) ?? (scroller === document ? [] : [{ x: 0, y: 0, at: -Infinity }]);
  const list = [...before, { ...positionOf(scroller), at: now }];
  // The last position seen before the recent ones is kept: it is what the frames painted then still showed.
  const firstRecent = list.findIndex(({ at }) => at >= now - RECENT_MS);
  seen.delete(scroller);
  seen.set(scroller, list.slice(Math.max(0, firstRecent - 1, list.length - MAX_SEEN)));
  for (const oldest of seen.keys()) {
    if (seen.size <= MAX_SCROLLERS) {
      break;
    }
    if (oldest !== document) {
      seen.delete(oldest);
    }
  }
}

/** Starts keeping the scroll positions of the document and of the boxes that scroll in it. */
export function watchScrolls(): void {
  note(document);
  listen(
    "scroll",
    (event) => {
      const { target } = event;
      if (target instanceof Element) {
        note(target);
      } else if (target === document) {
        note(document);
      }
    },
    { capture: true, passive: true },
  );
}

/**
 * How far what `scroller` holds, measured now, may sit from where a frame still painted shows it, one offset per
 * position it held recently; `{x: 0, y: 0}`, the position now, is always one.
 */
function shiftsOf(scroller: Scroller): Shift[] {
  const list = seen.get(scroller) ?? [];
  const since = performance.now() - RECENT_MS;
  const recent = list.filter(({ at }) => at >= since);
  // A scroll whose event has not come yet has not been painted: the last position seen still is.
  const before = list.at(-recent.length - 1) ?? list.at(-1);
  const now = positionOf(scroller);
  const shifts = new Map<string, Shift>([["0,0", { x: 0, y: 0 }]]);
  for (const { x, y } of before === undefined ? recent : [before, ...recent]) {
    const shift = { x: now.x - x, y: now.y - y };
    shifts.set(`${String(shift.x)},${String(shift.y)}`, shift);
  }
  return [...shifts.values()];
}

/** The document's shifts (`shiftsOf`). */
export function recentShifts(): Shift[] {
  return shiftsOf(document);
}

/**
 * Each box of the page that scrolled recently and is still in it, with its shifts other than none: of those followed,
 * and of `elements`, each one scrolled whose first scroll event has not come yet, as it scrolled from its start.
 */
export function recentlyScrolled(elements: readonly Element[]): Map<Element, Shift[]> {
  const scrolled = new Map<Element, Shift[]>();
  for (const element of elements) {
    // The document's scrolling element scrolls the viewport: its scroll is the document's own.
    if (
      (element.scrollTop !== 0 || element.scrollLeft !== 0) &&
      !seen.has(element) &&
      element !== element.ownerDocument.scrollingElement
    ) {
      scrolled.set(element, [{ x: element.scrollLeft, y: element.scrollTop }]);
    }
  }
  for (const scroller of seen.keys()) {
    if (scroller === document) {
      continue;
    }
    const box = scroller as Element;
    if (!box.isConnected) {
      seen.delete(box);
      continue;
    }
    const shifts = shiftsOf(box).filter(({ x, y }) => x !== 0 || y !== 0);
    if (shifts.length > 0) {
      scrolled.set(box, shifts);
    }
  }
  return scrolled;
}
