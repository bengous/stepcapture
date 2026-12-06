// What a frame reports of where it shows values, as the capture will show them: its fields and their repeats, read
// in every part of the page a frame still painted may show (`scrolled.ts`), each placed where that frame shows it.

import { ask } from "./ask.ts";
import { emptyFound, findIn, valueIn } from "./fields.ts";
import type { Found, FoundField } from "./fields.ts";
import { rememberedValues } from "./mask.ts";
import type { FieldsReport, PageMessage, Rect } from "./messages.ts";
import { repeatsIn, soughtOf } from "./repeats.ts";
import { recentlyScrolled, recentShifts } from "./scrolled.ts";
import type { Shift } from "./scrolled.ts";
import { goneBefore } from "./sent-fields.ts";
import { atPastScroll, intersect, unclippedPart } from "./visible.ts";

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

/** The frames whose fields cannot be placed, each whole, when its text shows a value sought. */
function wholesShowing(found: Found, sought: ReturnType<typeof soughtOf>): FoundField[] {
  return found.wholes.flatMap(({ field, places }) => {
    const hits = places.flatMap((place) => repeatsIn(place, sought));
    return hits.length === 0 ? [] : [{ ...field, secret: hits.some(({ secret }) => secret) }];
  });
}

/**
 * The fields and repeats as a frame painted before a box of the page scrolled shows them: measured again at each
 * position the box held, when one box scrolled a few times; otherwise each box that scrolled, whole, when it holds a
 * field that shows a value.
 */
function beforeBoxesScrolled(
  region: Rect,
  sought: ReturnType<typeof soughtOf>,
  elements: readonly Element[],
): Found["fields"] {
  const scrolled = recentlyScrolled(elements);
  const [only] = scrolled;
  if (scrolled.size === 1 && only !== undefined && only[1].length <= MAX_SHIFTS) {
    const [box, shifts] = only;
    return shifts.flatMap((shift) =>
      atPastScroll(new Map([[box, shift]]), () => {
        const then = emptyFound();
        findIn(document, { x: 0, y: 0 }, region, 0, then);
        return [
          ...then.fields,
          ...then.places.flatMap((place) => repeatsIn(place, sought)),
          ...wholesShowing(then, sought),
        ];
      }),
    );
  }
  return [...scrolled.keys()].flatMap((box) => {
    const shown = valueIn(box);
    const part = intersect(unclippedPart(box, globalThis.window), region);
    return shown === null || part === null
      ? []
      : [{ ...part, secret: shown === "secret", source: box }];
  });
}

/** A report, with the node that shows each of its fields' values. */
export interface SourcedReport {
  readonly report: FieldsReport;
  readonly sources: readonly Node[];
}

/**
 * Where this frame shows a value, in its viewport: the visible part of each field that shows one, including the
 * fields of its frames of the same origin, and each frame of another origin, which reports for itself. The values
 * remembered are this recorder's and those of the frames of the same origin it reads (`src/frame-memory.ts`).
 */
export function fieldsReport(): FieldsReport {
  return sourcedReport().report;
}

/** `fieldsReport`, with the node each field stands for. */
export function sourcedReport(): SourcedReport {
  const viewport = { width: innerWidth, height: innerHeight };
  const shifts = recentShifts();
  // The fields are read in every part of the page a frame still painted may show, then placed where each shows it.
  const region = shownBy(shifts, viewport);
  const read = emptyFound();
  findIn(document, { x: 0, y: 0 }, region, 0, read);
  const remembered = new Map(rememberedValues());
  for (const [value, secret] of read.remembered) {
    remembered.set(value, remembered.get(value) === true || secret);
  }
  const sought = soughtOf(read.values, remembered);
  for (const place of read.places) {
    read.fields.push(...repeatsIn(place, sought));
  }
  read.fields.push(
    ...wholesShowing(read, sought),
    ...beforeBoxesScrolled(region, sought, read.places[0]?.elements ?? []),
  );
  const screen: Rect = { left: 0, top: 0, ...viewport };
  const placed =
    shifts.length > MAX_SHIFTS
      ? [swept(shifts)]
      : shifts.map((shift) => ({ ...shift, width: 0, height: 0 }));
  const sources: Node[] = [];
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
      if (part === null) {
        return [];
      }
      sources.push(field.source);
      return [{ ...part, secret: field.secret }];
    }),
  );
  const frames = read.frames.map(({ box, clip }) => ({
    box,
    clip: clip === null ? null : intersect(clip, screen),
  }));
  return { report: { viewport, fields, frames }, sources };
}

/** Whether this frame's parent cannot read it, so that it reports for itself: the top frame, or one of another origin. */
function reportsForItself(): boolean {
  return globalThis.window === globalThis.top || globalThis.frameElement === null;
}

/**
 * Answers the service worker's question of round `round`, recording or not, since a card needs it too: the top frame
 * through `respond`; a frame its parent cannot read, with a report of its own.
 */
export function answerFields(
  round: string,
  respond: (report: FieldsReport) => void,
  sent?: (PageMessage & { type: "fields" })["sent"],
): void {
  if (globalThis.window === globalThis.top) {
    const report = fieldsReport();
    // Only the top frame sends fields with a step.
    respond(
      sent === undefined ? report : { ...report, ...goneBefore(sent.key, sent.count, sent.since) },
    );
  } else if (reportsForItself()) {
    ask({ type: "fields", round, report: fieldsReport() }).catch(() => {});
  }
}
