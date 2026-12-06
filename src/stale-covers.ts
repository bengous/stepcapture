// A typed field's step carries where the top frame's fields were as it was left (`src/sent-fields.ts`), drawn on its
// screenshot in case the image predates the page change the leaving set off. The capture starts the moment the step
// arrives, and the page often changes within the same few milliseconds (saucedemo's sign-in replaced by its product
// list), so nothing measured then tells which page the image shows (#36). A later capture of the tab does: one asked
// for once the top frame had painted the page without the field's node long enough before (`goneBefore`), that covers
// nothing there, and that draws there exactly what the step's image draws. The step's image then shows there the page
// as it was after the change, which holds no value to cover: the field's box is dropped. Anything else keeps it.
import { drawnAlike } from "./canvas.ts";
import { coversOf } from "./covers.ts";
import { measure } from "./measure.ts";
import type { Rect } from "./messages.ts";
import type { Capture } from "./shots.ts";

// How long a step waits for a later capture of its tab: the click that left the field makes one within a second.
const LATER_WAIT_MS = 2500;

function contains(outer: Rect, inner: Rect): boolean {
  return (
    outer.left <= inner.left &&
    outer.top <= inner.top &&
    outer.left + outer.width >= inner.left + inner.width &&
    outer.top + outer.height >= inner.top + inner.height
  );
}

function overlaps(one: Rect, other: Rect): boolean {
  return (
    one.left < other.left + other.width &&
    other.left < one.left + one.width &&
    one.top < other.top + other.height &&
    other.top < one.top + one.height
  );
}

/** What `staleSent` reads besides the capture: given for the unit tests. */
export interface Helpers {
  readonly later: (tabId: number, after: number, waitMs: number) => Promise<Capture | null>;
  readonly ask?: typeof measure;
  readonly alike?: typeof drawnAlike;
}

/**
 * The fields sent with the step of `taken` that would be covered, whose node had left the page as it was measured,
 * and that no box its measures cover holds. A field the page only moved, or removed later, is kept without waiting.
 */
async function pendingOf(taken: Capture, maskValues: boolean): Promise<number[]> {
  const moments = await taken.measured;
  const gone = new Set(moments.flatMap(({ top }) => top?.gone ?? []));
  const removed = new Set(moments.flatMap(({ top }) => top?.removed ?? []));
  const measured = coversOf(moments, maskValues)?.rects ?? [];
  return (taken.sent?.report.fields ?? []).flatMap((field, index) =>
    (maskValues || field.secret) &&
    removed.has(index) &&
    !gone.has(index) &&
    !measured.some((rect) => contains(rect, field))
      ? [index]
      : [],
  );
}

/**
 * The fields sent with the step of `taken` that its image surely does not show, by index, for `coversOf`; waits for
 * a later capture of the tab only when a field drawn from the report is in no box the capture's measures cover.
 */
export async function staleSent(
  taken: Capture,
  maskValues: boolean,
  { later, ask = measure, alike = drawnAlike }: Helpers,
): Promise<ReadonlySet<number>> {
  const { sent, tabId } = taken;
  if (sent === null || sent.key === null || tabId === null) {
    return new Set();
  }
  const fields = sent.report.fields;
  const pending = await pendingOf(taken, maskValues);
  if (pending.length === 0) {
    return new Set();
  }
  const next = await later(tabId, taken.returned, LATER_WAIT_MS);
  if (next === null) {
    return new Set();
  }
  // Asked now about the moment the later capture started: which nodes were then long gone from what was painted.
  const asked = await ask(tabId, {
    key: sent.key,
    count: fields.length,
    since: next.since,
  });
  const painted = new Set(asked.top?.gone ?? []);
  const nextCovers = coversOf(await next.measured, maskValues, next.sent?.report ?? null);
  if (nextCovers === null || nextCovers.viewportWidth !== sent.report.viewport.width) {
    return new Set();
  }
  const free = pending.flatMap((index) => {
    const field = fields[index];
    return field !== undefined &&
      painted.has(index) &&
      !nextCovers.rects.some((rect) => overlaps(rect, field))
      ? [{ index, field }]
      : [];
  });
  if (free.length === 0) {
    return new Set();
  }
  const same = await alike(
    taken.png,
    next.png,
    free.map(({ field }) => field),
    sent.report.viewport.width,
  );
  return new Set(free.filter((_, at) => same[at] === true).map(({ index }) => index));
}
