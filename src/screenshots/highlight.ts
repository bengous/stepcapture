// The frame drawn around a step's element on its screenshot, and the ring where a click landed: what is drawn, from
// the step's `highlight`, the same in the framed image of the export (`canvas.ts`) and over the clean image in the
// report (`src/html-report/step.ts`). Pure, for the unit tests and both sides.
import type { Highlight } from "../export/session.ts";
import type { FieldsReport, Located, Rect } from "../messages.ts";
import { placementsOf } from "./covers.ts";
import type { Measured } from "./covers.ts";

/** How far outside the element the frame is drawn, in CSS pixels, so that it hides none of it. */
const FRAME_OUTSET_PX = 5;
/** The outline's yellow line, and the graphite line on each side of it that makes it show on any page (`outlined`). */
export const FRAME_LINE_PX = 3;
export const FRAME_EDGE_PX = 1;
/** The ring where the click landed, its radius to the middle of its line. */
export const RING_RADIUS_PX = 7.5;
/**
 * The ring is drawn only on an element at least this wide and this tall: on a button, a field, a cell or a slider the
 * frame already says where the click was, and the ring would only hide what it frames.
 */
export const RING_MIN_SIDE_PX = 80;

/** A highlight whose element is framed on the screenshot. */
export type Framed = Highlight & { readonly box: Rect };

/**
 * Whether a frame is drawn: the element is on the screenshot, seen or covered, and the viewport it is placed in has a
 * size to scale it by.
 */
export function isFramed(highlight: Highlight | null): highlight is Framed {
  return (
    highlight !== null &&
    highlight.box !== null &&
    highlight.seen !== "gone" &&
    highlight.viewport.width > 0 &&
    highlight.viewport.height > 0
  );
}

/** Whether the ring where the click landed is drawn: on a framed element large enough. */
export function showsRing(
  highlight: Highlight | null,
): highlight is Framed & { readonly point: NonNullable<Highlight["point"]> } {
  return (
    isFramed(highlight) &&
    highlight.point !== null &&
    highlight.box.width >= RING_MIN_SIDE_PX &&
    highlight.box.height >= RING_MIN_SIDE_PX
  );
}

/** The frame's box, outside the element, in CSS pixels of the top frame's viewport. */
export function frameBox(box: Rect): Rect {
  return {
    left: box.left - FRAME_OUTSET_PX,
    top: box.top - FRAME_OUTSET_PX,
    width: box.width + 2 * FRAME_OUTSET_PX,
    height: box.height + 2 * FRAME_OUTSET_PX,
  };
}

/** A report placed nowhere but sized as a frame's viewport, to find where `located` sits among the frame boxes. */
function sizedAs(viewport: Located["viewport"]): FieldsReport {
  return { viewport, fields: [], frames: [] };
}

/**
 * The step's `highlight`, from where its recorder said the element was as the screenshot was taken (`located`, or,
 * when its frame did not answer then, `sent` with a typed field's step), and what the frames said at that moment: a
 * box measured in a frame that could not reach the top frame is placed as its fields are, in the one frame box whose
 * size is its viewport's, and is `unplaced` when none or several are.
 */
export function highlightOf(
  located: Located | null,
  sent: Located | null,
  measured: Measured | null,
): Highlight | null {
  const found = located ?? sent;
  const top = measured?.top ?? null;
  if (found === null) {
    return top === null ? null : { seen: "gone", box: null, point: null, viewport: top.viewport };
  }
  const { seen, box, point, viewport, placed } = found;
  if (placed || box === null) {
    return { seen, box: seen === "gone" ? null : box, point, viewport: top?.viewport ?? viewport };
  }
  const places = measured === null || top === null ? [] : placementsOf(measured, sizedAs(viewport));
  const [only] = places;
  if (top === null || only === undefined || places.length > 1) {
    return { seen: "unplaced", box: null, point: null, viewport: top?.viewport ?? viewport };
  }
  return {
    seen,
    box: { ...box, left: box.left + only.x, top: box.top + only.y },
    point: point === null ? null : { x: point.x + only.x, y: point.y + only.y },
    viewport: top.viewport,
  };
}
