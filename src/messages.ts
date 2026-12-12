// Every request between the popup, the recorder in each page and the service worker, with what each one answers.
// The service worker checks a request against `RequestSchema` before acting on it: a page's process sends them too.

import type { Followed } from "./export/downloads.ts";
import type { Exported, ExportState } from "./export/export.ts";
import { PointSchema, StepDraftSchema, TargetSchema, ViewportSchema } from "./export/session.ts";
import type { Immutable, Session, ShotKey, Step } from "./export/session.ts";
import type { Settings, SettingsRead } from "./settings/defaults.ts";
import { SettingsSchema } from "./settings/settings.ts";
import { WIDGET_ACTIONS } from "./widget/actions.ts";
import { z } from "./zod.ts";

/** One element described for a conversation, outside any recording: the element card. */
const CardSchema = z.object({ url: z.string(), title: z.string(), target: TargetSchema });
export type Card = Immutable<z.infer<typeof CardSchema>>;

/** Where the element sits in the viewport, in CSS pixels, to crop the screenshot on it. */
const BoxSchema = z.object({
  left: z.number(),
  top: z.number(),
  width: z.number(),
  height: z.number(),
  viewportWidth: z.number().positive(),
});
export type Box = z.infer<typeof BoxSchema>;

/** A part of a frame's viewport, in its CSS pixels. */
const RectSchema = z.object({
  left: z.number(),
  top: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});
export type Rect = z.infer<typeof RectSchema>;

/**
 * Where a frame shows a value, measured by its recorder as the tab is captured, so that the screenshot covers it
 * (`src/screenshots/fields.ts`, `src/screenshots/covers.ts`): the visible part of each field that shows one, `secret` for a password shown in
 * clear, including the fields of the frames of its own origin; and each frame of another origin, which measures
 * itself, by its content box and the part of it that is visible, or `transformed`, by the box it is drawn in when a
 * transform or a zoom draws it otherwise than its document is laid out. `transition` when a document it read was in a view
 * transition, whose snapshot of the old view the screen may show over a document that no longer holds it.
 */
export const FieldsReportSchema = z.object({
  viewport: ViewportSchema,
  fields: z.array(RectSchema.extend({ secret: z.boolean() })).max(20_000),
  frames: z
    .array(
      z.object({
        box: RectSchema,
        clip: RectSchema.nullable(),
        transformed: z.literal(true).optional(),
      }),
    )
    .max(1000),
  transition: z.boolean().optional(),
});
export type FieldsReport = Immutable<z.infer<typeof FieldsReportSchema>>;

/**
 * Where a step's element is, as the recorder of the frame it is in measures it (`src/screenshots/highlight-page.ts`):
 * its box and the click's point, in CSS pixels of the top frame's viewport when `placed`, else of the outermost frame
 * of its origin, whose `viewport` it gives, for the service worker to place it as it places a frame's fields.
 */
export const LocatedSchema = z.object({
  seen: z.enum(["visible", "covered", "gone"]),
  box: RectSchema.nullable(),
  point: PointSchema.nullable(),
  viewport: ViewportSchema,
  placed: z.boolean(),
});
export type Located = Immutable<z.infer<typeof LocatedSchema>>;

/**
 * Where the widget stands in the page (`src/widget/`): `x` and `y` place it in the room the viewport leaves around it,
 * 0 at the left or top edge, 1 at the right or bottom one, so that it keeps its edge as the window or the widget
 * changes size; `open` when it shows its card rather than its pill.
 */
export const WidgetPlaceSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  open: z.boolean(),
});
export type WidgetPlace = z.infer<typeof WidgetPlaceSchema>;

export const RequestSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status") }),
  // A typed field's step comes with the fields of the top frame measured as it was left, before the page changes.
  // `mark` names the step's element to its recorder, which says where it is as the screenshot is taken; a typed field's
  // step also says where the field was as it was left, for when its frame no longer answers then.
  z.object({
    type: z.literal("step"),
    step: StepDraftSchema,
    fields: FieldsReportSchema.optional(),
    mark: z.string().max(64).optional(),
    located: LocatedSchema.optional(),
  }),
  // A frame of another origin than its parent says where it shows values, when the service worker asks (`round`).
  z.object({ type: z.literal("fields"), round: z.string(), report: FieldsReportSchema }),
  z.object({ type: z.literal("start"), name: z.string(), maskValues: z.boolean() }),
  z.object({ type: z.literal("stop") }),
  z.object({ type: z.literal("resume") }),
  z.object({ type: z.literal("pick") }),
  // Esc in the side panel, which keeps the keyboard: the pointing in the page, or the card it opened, is cancelled.
  z.object({ type: z.literal("unpick") }),
  // The step by when it was recorded and by its screenshot, not by its rank: once a deletion before it is stored, the
  // rank a list drawn earlier gives names the step after it.
  z.object({ type: z.literal("delete"), at: z.string(), shot: z.string().nullable() }),
  z.object({ type: z.literal("get") }),
  z.object({ type: z.literal("step-lost") }),
  z.object({ type: z.literal("export") }),
  z.object({ type: z.literal("export-state") }),
  z.object({ type: z.literal("clear") }),
  z.object({ type: z.literal("copy") }),
  z.object({ type: z.literal("card"), card: CardSchema, box: BoxSchema }),
  z.object({
    type: z.literal("save-card"),
    card: CardSchema,
    image: z.templateLiteral(["data:image/png;base64,", z.string()]).nullable(),
    imageError: z.string().nullable(),
  }),
  // The widget in the recorded page: what its buttons ask, and where the tester left it.
  z.object({ type: z.literal("widget"), action: z.enum(WIDGET_ACTIONS) }),
  z.object({ type: z.literal("widget-place"), place: WidgetPlaceSchema }),
  z.object({ type: z.literal("getSettings") }),
  z.object({
    type: z.literal("saveSettings"),
    settings: SettingsSchema.extend({ folder: z.string() }),
  }),
]);

export type Request = Immutable<z.infer<typeof RequestSchema>>;
export type RequestType = Request["type"];
export type RequestOf<K extends RequestType> = Extract<Request, { readonly type: K }>;

export interface Replies {
  /** `widget` to the top frame of the recorded tab, when the widget shows there. */
  readonly status: {
    readonly recording: boolean;
    readonly maskValues: boolean;
    readonly widget: WidgetView | null;
  };
  readonly step: null;
  readonly fields: null;
  readonly start: null;
  readonly stop: null;
  readonly resume: null;
  readonly pick: null;
  readonly unpick: null;
  /** The step is deleted; what the tester is told when its screenshot could not leave storage, `null` otherwise. */
  readonly delete: string | null;
  readonly get: Session | null;
  /** That a step of the recording could not be kept, and why, while the toolbar icon says it; `null` otherwise. */
  readonly "step-lost": string | null;
  /** The zip written in the folder chosen on disk, or its download as the browser has it once started. */
  readonly export: Exported;
  /**
   * The recording's last export, followed since, or `"preparing"` while its zip builds, then how many of its images are
   * ready; `null` before any, and once
   * the recording changes or starts again.
   */
  readonly "export-state": ExportState | null;
  readonly clear: null;
  /** The card as text, and the screenshot around the element as a PNG data URL, or why there is none. */
  readonly card: { readonly text: string } & CardImage;
  readonly copy: null;
  /** The files are started; a `card-saved` message tells the page what became of them. */
  readonly "save-card": null;
  readonly widget: null;
  readonly "widget-place": null;
  readonly getSettings: SettingsRead;
  readonly saveSettings: Settings;
}

export type PngDataUrl = `data:image/png;base64,${string}`;
export type CardImage =
  | { readonly image: PngDataUrl; readonly imageError: null }
  | { readonly image: null; readonly imageError: string };

export type Answer<K extends RequestType> =
  | { readonly ok: true; readonly result: Replies[K] }
  | { readonly ok: false; readonly error: string };

/** Ties a reply to the request it answers: `result` is checked against what that request type promises. */
export function done<K extends RequestType>(_type: K, result: Replies[K]): Answer<K> {
  return { ok: true, result };
}

/** A step as the widget lists it: its number, its kind, the verb and what it acted on. */
export interface WidgetLine {
  readonly number: number;
  readonly kind: Step["kind"];
  readonly verb: string;
  readonly what: string;
}

/** What the widget in the recorded page shows, as the service worker sends it. */
export interface WidgetView {
  readonly recording: boolean;
  readonly name: string;
  readonly count: number;
  /** The count in words, as the popup says it (`stepsCount`). */
  readonly counted: string;
  /** Where the recording stands, as the popup says it (`stateLine`). */
  readonly state: string;
  /** That a step could not be kept, as the popup says it; `null` while none was lost. */
  readonly lost: string | null;
  /** The last steps, oldest first. */
  readonly last: readonly WidgetLine[];
  /** What became of the last export, as the popup says it; empty before any. */
  readonly exported: string;
  readonly exportFailed: boolean;
  readonly place: WidgetPlace;
  /** The browser's zoom on the recorded tab, which the widget undoes to keep its size on the screen. */
  readonly zoom: number;
}

/** What the service worker tells the recorder of a page. */
export type PageMessage =
  | { readonly type: "state"; readonly recording: boolean; readonly maskValues: boolean }
  | { readonly type: "pick" }
  | { readonly type: "unpick" }
  /**
   * The recording is about to end: the frame whose keyboard is in a field typed in writes it, and answers `true` once
   * the service worker has handled its step (kept it, or said why not).
   */
  | { readonly type: "settle" }
  | { readonly type: "copy" }
  /** Where the frames show values: the top frame answers with its report, a frame of another origin sends its own. */
  | { readonly type: "fields"; readonly round: string }
  /** Where the element of the step `mark` names is now: the frame that sent the step answers with a `Located`. */
  | { readonly type: "whereIs"; readonly mark: string }
  /** Whether a view transition runs: a frame in one answers `true`, the others do not answer. */
  | { readonly type: "transition" }
  | { readonly type: "card-saved"; readonly files: readonly Pick<Followed, "file" | "arrival">[] }
  /** To the top frame: the widget as it now stands, or `null` to take it off. */
  | { readonly type: "widget"; readonly view: WidgetView | null }
  /**
   * To the top frame, around each capture: `on` takes the widget off the screen, and its answer comes once the page
   * has been drawn without it; then it comes back. Both answer the document's own token (`widgetCapturing`).
   */
  | { readonly type: "capturing"; readonly on: boolean };

/** What `chrome.storage.local` holds: the recording, and one data URL per screenshot. */
export type StoredShots = Record<ShotKey, string>;
