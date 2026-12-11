// Every request between the popup, the recorder in each page and the service worker, with what each one answers.
// The service worker checks a request against `RequestSchema` before acting on it: a page's process sends them too.

import type { Followed } from "./export/downloads.ts";
import type { Exported, ExportState } from "./export/export.ts";
import { StepDraftSchema, TargetSchema } from "./export/session.ts";
import type { Immutable, Session, ShotKey } from "./export/session.ts";
import type { Settings, SettingsRead } from "./settings/defaults.ts";
import { SettingsSchema } from "./settings/settings.ts";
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
  viewport: z.object({ width: z.number().nonnegative(), height: z.number().nonnegative() }),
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
  point: z.object({ x: z.number(), y: z.number() }).nullable(),
  viewport: z.object({ width: z.number().nonnegative(), height: z.number().nonnegative() }),
  placed: z.boolean(),
});
export type Located = Immutable<z.infer<typeof LocatedSchema>>;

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
  z.object({ type: z.literal("delete"), index: z.int().min(0) }),
  z.object({ type: z.literal("get") }),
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
  readonly status: { readonly recording: boolean; readonly maskValues: boolean };
  readonly step: null;
  readonly fields: null;
  readonly start: null;
  readonly stop: null;
  readonly resume: null;
  readonly pick: null;
  readonly delete: null;
  readonly get: Session | null;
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

/** What the service worker tells the recorder of a page. */
export type PageMessage =
  | { readonly type: "state"; readonly recording: boolean; readonly maskValues: boolean }
  | { readonly type: "pick" }
  | { readonly type: "copy" }
  /** Where the frames show values: the top frame answers with its report, a frame of another origin sends its own. */
  | { readonly type: "fields"; readonly round: string }
  /** Where the element of the step `mark` names is now: the frame that sent the step answers with a `Located`. */
  | { readonly type: "whereIs"; readonly mark: string }
  /** Whether a view transition runs: a frame in one answers `true`, the others do not answer. */
  | { readonly type: "transition" }
  | { readonly type: "card-saved"; readonly files: readonly Pick<Followed, "file" | "arrival">[] };

/** What `chrome.storage.local` holds: the recording, and one data URL per screenshot. */
export type StoredShots = Record<ShotKey, string>;
