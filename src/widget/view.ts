// What the widget shows of a recording, built by the service worker: the widget runs in the page, where the recorder
// takes no schema and no step formatting of its own.
import type { ExportState } from "../export/export.ts";
import type { Session } from "../export/session.ts";
import type { WidgetPlace, WidgetView } from "../messages.ts";
import { exportFailed, exportLine } from "../pages/export-line.ts";
import { stateLine, stepLine, stepsCount, verbOf } from "../pages/step-line.ts";

/** How many of the last steps the open widget lists. */
export const WIDGET_LINES = 3;

/** Where a widget first shows: open, in the bottom right corner. */
export const FIRST_PLACE: WidgetPlace = { x: 1, y: 1, open: true };

export function widgetView(
  session: Session,
  place: WidgetPlace,
  exported: ExportState | null,
): Omit<WidgetView, "zoom" | "lost"> {
  const { steps } = session;
  const from = Math.max(0, steps.length - WIDGET_LINES);
  return {
    recording: session.recording,
    name: session.name,
    count: steps.length,
    counted: stepsCount(steps.length),
    state: stateLine(session.recording, steps.length),
    last: steps.slice(from).map((step, index) => ({
      number: from + index + 1,
      kind: step.kind,
      verb: verbOf(step),
      what: step.kind === "expect" && step.note !== "" ? step.note : stepLine(step).what,
    })),
    exported: exportLine(exported),
    exportFailed: exportFailed(exported),
    place,
  };
}
