// Every request between the popup, the recorder in each page and the service worker, with what each one answers.
// The service worker checks a request against `RequestSchema` before acting on it: a page's process sends them too.

import type { Settings, SettingsRead } from "./defaults.ts";
import { StepDraftSchema } from "./session.ts";
import type { Immutable, Session, ShotKey } from "./session.ts";
import { SettingsSchema } from "./settings.ts";
import { z } from "./zod.ts";

export const RequestSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status") }),
  z.object({ type: z.literal("step"), step: StepDraftSchema }),
  z.object({ type: z.literal("start"), name: z.string(), maskValues: z.boolean() }),
  z.object({ type: z.literal("stop") }),
  z.object({ type: z.literal("resume") }),
  z.object({ type: z.literal("pick") }),
  z.object({ type: z.literal("delete"), index: z.int().min(0) }),
  z.object({ type: z.literal("get") }),
  z.object({ type: z.literal("build") }),
  z.object({ type: z.literal("export") }),
  z.object({ type: z.literal("clear") }),
  z.object({ type: z.literal("getSettings") }),
  z.object({
    type: z.literal("saveSettings"),
    settings: SettingsSchema.extend({ folder: z.string() }),
  }),
]);

export type Request = Immutable<z.infer<typeof RequestSchema>>;
export type RequestType = Request["type"];
export type RequestOf<K extends RequestType> = Extract<Request, { readonly type: K }>;

export interface ExportFile {
  readonly filename: string;
  readonly url: string;
}

export interface Replies {
  readonly status: { readonly recording: boolean; readonly maskValues: boolean };
  readonly step: null;
  readonly start: null;
  readonly stop: null;
  readonly resume: null;
  readonly pick: null;
  readonly delete: null;
  readonly get: Session | null;
  readonly build: { readonly folder: string; readonly files: readonly ExportFile[] };
  readonly export: { readonly folder: string; readonly count: number };
  readonly clear: null;
  readonly getSettings: SettingsRead;
  readonly saveSettings: Settings;
}

export type Answer<K extends RequestType> =
  | { readonly ok: true; readonly result: Replies[K] }
  | { readonly ok: false; readonly error: string };

/** What the service worker tells the recorder of a page. */
export type PageMessage =
  | { readonly type: "state"; readonly recording: boolean; readonly maskValues: boolean }
  | { readonly type: "pick" };

/** What `chrome.storage.local` holds: the recording, and one data URL per screenshot. */
export type StoredShots = Record<ShotKey, string>;
