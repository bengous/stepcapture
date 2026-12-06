// Where the page was scrolled to in the frames it may still be showing. A capture copies the last frame painted,
// which can lag behind a scroll the page or the tester just made: the layout then measures fields where the image
// does not show them yet. The positions the document's scroll events saw recently are kept, so that a report
// covers each field at every position a painted frame may hold.

interface Seen {
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

// A painted frame is not older than this: a capture follows its measure within one or two frames.
const RECENT_MS = 300;
// Positions kept at most, against a page that scrolls without end.
const MAX_SEEN = 64;

/** How far the page moved a field, in CSS pixels. */
export interface Shift {
  readonly x: number;
  readonly y: number;
}

let seen: Seen[] = [];

function note(): void {
  seen.push({ x: scrollX, y: scrollY, at: performance.now() });
  const since = performance.now() - RECENT_MS;
  // The last position seen before the recent ones is kept: it is what the frames painted then still showed.
  const firstRecent = seen.findIndex(({ at }) => at >= since);
  seen = seen.slice(Math.max(0, firstRecent - 1, seen.length - MAX_SEEN));
}

/** Starts keeping the document's scroll positions. */
export function watchScrolls(): void {
  note();
  addEventListener(
    "scroll",
    (event) => {
      if (event.target === document) {
        note();
      }
    },
    { capture: true, passive: true },
  );
}

/**
 * How far a field measured now may sit from where a frame still painted shows it, one offset per position the
 * document held recently; `{x: 0, y: 0}`, the position now, is always one.
 */
export function recentShifts(): Shift[] {
  const since = performance.now() - RECENT_MS;
  const recent = seen.filter(({ at }) => at >= since);
  // A scroll whose event has not come yet has not been painted: the last position seen still is.
  const before = seen.at(-recent.length - 1) ?? seen.at(-1);
  const shifts = new Map<string, Shift>([["0,0", { x: 0, y: 0 }]]);
  for (const { x, y } of before === undefined ? recent : [before, ...recent]) {
    const shift = { x: scrollX - x, y: scrollY - y };
    shifts.set(`${shift.x},${shift.y}`, shift);
  }
  return [...shifts.values()];
}
