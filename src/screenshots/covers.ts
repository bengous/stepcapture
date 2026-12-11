// What a screenshot covers, from where the frames of the tab said they show values as it was captured: pure, for the
// unit tests. A frame of another origin measures itself, in its own viewport; its parent knows only the box of its
// frame element. A report is placed in the box whose size is its viewport's: in each such box when several match,
// and, when none does, every box of another origin is covered whole. A box no report matches is covered whole. A box
// drawn otherwise than its frame's document is laid out (`transformed`: scaled, turned, mirrored) is matched to no
// report, whose fields would be placed unturned: it is covered whole with the mask option, and without it when any
// frame of another origin shows a password.

import type { FieldsReport, Rect } from "../messages.ts";

/** What the frames of the tab said at one moment of a capture: the top frame, and the frames of another origin. */
export interface Measured {
  readonly top: FieldsReport | null;
  readonly others: readonly FieldsReport[];
}

/** The parts of the capture to cover, in CSS pixels of the top frame's viewport, whose width scales them. */
export interface Covers {
  readonly viewportWidth: number;
  readonly rects: readonly Rect[];
}

// A report is matched to a frame element whose content box differs from its viewport by less than this.
const SIZE_SLACK_PX = 1.5;
const MAX_DEPTH = 8;
// Frame boxes followed at most, against a page whose frames would place reports in each other without end.
const MAX_BOXES = 2000;

interface Placement {
  readonly x: number;
  readonly y: number;
  readonly clip: Rect;
}

function intersect(one: Rect, other: Rect): Rect | null {
  const left = Math.max(one.left, other.left);
  const top = Math.max(one.top, other.top);
  const right = Math.min(one.left + one.width, other.left + other.width);
  const bottom = Math.min(one.top + one.height, other.top + other.height);
  return right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top }
    : null;
}

function fits(report: FieldsReport, box: Rect): boolean {
  return (
    Math.abs(report.viewport.width - box.width) < SIZE_SLACK_PX &&
    Math.abs(report.viewport.height - box.height) < SIZE_SLACK_PX
  );
}

/** How many frame elements of another origin the reports name: as many reports are awaited. */
export function framesNamed(measured: Measured): number {
  return [measured.top, ...measured.others].reduce(
    (count, report) => count + (report?.frames.length ?? 0),
    0,
  );
}

interface Placed {
  /** Where each report placed sits in the top frame's viewport: in several places when frame boxes alike match it. */
  readonly placements: ReadonlyMap<FieldsReport, readonly Placement[]>;
  /** Each visible frame box of another origin, in the top frame's viewport, and whether a report was placed in it. */
  readonly boxes: readonly {
    readonly clip: Rect;
    readonly matched: boolean;
    readonly transformed: boolean;
  }[];
  /** The reports that match a frame box, visible or not. */
  readonly fitted: ReadonlySet<FieldsReport>;
}

/** Places each report of another origin in the frame boxes that match it, from the top frame down. */
function place(top: FieldsReport, others: readonly FieldsReport[]): Placed {
  const placements = new Map<FieldsReport, Placement[]>([[top, []]]);
  const boxes: { readonly clip: Rect; readonly matched: boolean; readonly transformed: boolean }[] =
    [];
  const fitted = new Set<FieldsReport>();
  const viewport: Rect = { left: 0, top: 0, ...top.viewport };
  const queue = [{ report: top, at: { x: 0, y: 0, clip: viewport }, depth: 0 }];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const { report: owner, at, depth } = next;
    placements.get(owner)?.push(at);
    for (const frame of owner.frames) {
      const transformed = frame.transformed === true;
      const inside = transformed
        ? []
        : others.filter((report) => report !== top && fits(report, frame.box));
      for (const report of inside) {
        fitted.add(report);
      }
      const visible =
        frame.clip === null
          ? null
          : intersect(
              { ...frame.clip, left: frame.clip.left + at.x, top: frame.clip.top + at.y },
              at.clip,
            );
      if (visible === null) {
        continue;
      }
      // Past the limits a box is not followed, and is covered whole as one no report matches.
      const followed = depth + 1 < MAX_DEPTH && boxes.length < MAX_BOXES ? inside : [];
      boxes.push({ clip: visible, matched: followed.length > 0, transformed });
      for (const report of followed) {
        placements.set(report, placements.get(report) ?? []);
        queue.push({
          report,
          at: { x: frame.box.left + at.x, y: frame.box.top + at.y, clip: visible },
          depth: depth + 1,
        });
      }
    }
  }
  return { placements, boxes, fitted };
}

/**
 * Where `report`, a frame's report not among `measured`'s, sits in the top frame's viewport: in each frame box of
 * another origin its viewport's size matches, as the fields of a frame are placed.
 */
export function placementsOf(
  measured: Measured,
  report: FieldsReport,
): readonly { readonly x: number; readonly y: number }[] {
  const { top, others } = measured;
  if (top === null) {
    return [];
  }
  return place(top, [...others, report]).placements.get(report) ?? [];
}

/** The parts of one moment's capture to cover; `null` when the top frame did not say. */
function coversAt(measured: Measured, maskValues: boolean): Rect[] | null {
  const { top, others } = measured;
  if (top === null) {
    return null;
  }
  const covered = (field: FieldsReport["fields"][number]): boolean => maskValues || field.secret;
  const { placements, boxes, fitted } = place(top, others);
  const rects: Rect[] = [];
  for (const [report, at] of placements) {
    for (const field of report.fields.filter(covered)) {
      for (const { x, y, clip } of at) {
        const part = intersect({ ...field, left: field.left + x, top: field.top + y }, clip);
        if (part !== null) {
          rects.push(part);
        }
      }
    }
  }
  // A report no frame box matches could be in any of them.
  const unplaced = others.some(
    (report) =>
      !fitted.has(report) &&
      report.viewport.width > 0 &&
      report.viewport.height > 0 &&
      report.fields.some(covered),
  );
  // A box drawn turned or scaled is matched to no report, of which any may be drawn there.
  const anyShown = others.some((report) => report.fields.some(covered));
  for (const { clip, matched, transformed } of boxes) {
    if (unplaced || (maskValues && !matched) || (transformed && anyShown)) {
      rects.push(clip);
    }
  }
  return rects;
}

/**
 * What to cover of a capture, from the reports of each moment it was measured at (`extra`: the top frame's own
 * fields, said with a step, with no frame placed from them). `null` when the top frame said nothing at any moment:
 * nothing then tells where its values are.
 */
export function coversOf(
  moments: readonly Measured[],
  maskValues: boolean,
  extra: readonly FieldsReport[] = [],
): Covers | null {
  let viewportWidth = 0;
  const rects: Rect[] = [];
  for (const measured of moments) {
    const found = coversAt(measured, maskValues);
    if (found !== null && measured.top !== null) {
      viewportWidth ||= measured.top.viewport.width;
      rects.push(...found);
    }
  }
  for (const report of extra) {
    viewportWidth ||= report.viewport.width;
    const viewport: Rect = { left: 0, top: 0, ...report.viewport };
    for (const field of report.fields) {
      const part = maskValues || field.secret ? intersect(field, viewport) : null;
      if (part !== null) {
        rects.push(part);
      }
    }
  }
  return viewportWidth > 0 ? { viewportWidth, rects } : null;
}
