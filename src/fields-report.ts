// What a frame reports of where it shows values, as the capture will show them: its fields and their repeats, read
// in every part of the page a frame still painted may show (`scrolled.ts`), each placed where that frame shows it.

import { emptyFound, findIn } from "./fields.ts";
import type { FieldsReport, Rect } from "./messages.ts";
import { repeatsIn } from "./repeats.ts";
import { recentShifts } from "./scrolled.ts";
import type { Shift } from "./scrolled.ts";
import { intersect } from "./visible.ts";

// Past this many recent scroll positions, a field is covered over the whole band it swept, once.
const MAX_SHIFTS = 4;

/** The part of the page the viewport showed at each shift. */
function shownBy(
  shifts: readonly Shift[],
  viewport: { readonly width: number; readonly height: number },
): Rect {
  const lefts = shifts.map(({ x }) => -x);
  const tops = shifts.map(({ y }) => -y);
  const left = Math.min(...lefts);
  const top = Math.min(...tops);
  return {
    left,
    top,
    width: Math.max(...lefts) - left + viewport.width,
    height: Math.max(...tops) - top + viewport.height,
  };
}

/** One shift that stretches a field over every position the shifts give it. */
function swept(
  shifts: readonly Shift[],
): Shift & { readonly width: number; readonly height: number } {
  const xs = shifts.map(({ x }) => x);
  const ys = shifts.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/**
 * Where this frame shows a value, in its viewport: the visible part of each field that shows one, including the
 * fields of its frames of the same origin, and each frame of another origin, which reports for itself.
 */
export function fieldsReport(): FieldsReport {
  const viewport = { width: innerWidth, height: innerHeight };
  const shifts = recentShifts();
  // The fields are read in every part of the page a frame still painted may show, then placed where each shows it.
  const read = emptyFound();
  findIn(document, { x: 0, y: 0 }, shownBy(shifts, viewport), 0, read);
  for (const place of read.places) {
    read.fields.push(...repeatsIn(place, read.values));
  }
  const screen: Rect = { left: 0, top: 0, ...viewport };
  const placed =
    shifts.length > MAX_SHIFTS
      ? [swept(shifts)]
      : shifts.map((shift) => ({ ...shift, width: 0, height: 0 }));
  const fields = read.fields.flatMap((field) =>
    placed.flatMap(({ x, y, width, height }) => {
      const part = intersect(
        {
          left: field.left + x,
          top: field.top + y,
          width: field.width + width,
          height: field.height + height,
        },
        screen,
      );
      return part === null ? [] : [{ ...part, secret: field.secret }];
    }),
  );
  const frames = read.frames.map(({ box, clip }) => ({
    box,
    clip: clip === null ? null : intersect(clip, screen),
  }));
  return { viewport, fields, frames };
}

/** Whether this frame's parent cannot read it, so that it reports for itself: the top frame, or one of another origin. */
export function reportsForItself(): boolean {
  return globalThis.window === globalThis.top || globalThis.frameElement === null;
}
