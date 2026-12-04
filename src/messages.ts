// Every request between the popup, the recorder in each page and the service worker, with what each one answers.
// The service worker checks a request against `RequestSchema` before acting on it: a page's process sends them too.

import type { Settings, SettingsRead } from "./defaults.ts";
import type { Followed } from "./downloads.ts";
import type { ExportState } from "./export.ts";
import { StepDraftSchema, TargetSchema } from "./session.ts";
import type { Immutable, Session, ShotKey } from "./session.ts";
import { SettingsSchema } from "./settings.ts";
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

export const RequestSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status") }),
  z.object({ type: z.literal("step"), step: StepDraftSchema }),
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
  readonly start: null;
  readonly stop: null;
  readonly resume: null;
  readonly pick: null;
  readonly delete: null;
  readonly get: Session | null;
  /** The zip's download as the browser has it once started; a dialog may still hold it. */
  readonly export: Followed;
  /**
   * The recording's last export, followed since, or `"preparing"` while its zip builds; `null` before any, and once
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
  | { readonly type: "card-saved"; readonly files: readonly Pick<Followed, "file" | "arrival">[] };

/** What `chrome.storage.local` holds: the recording, and one data URL per screenshot. */
export type StoredShots = Record<ShotKey, string>;
