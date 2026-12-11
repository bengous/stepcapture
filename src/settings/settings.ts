// The tester's settings as `chrome.storage.local` holds them, under `settings`; never `storage.sync`, which would send
// them to the browser vendor's servers. Absent, they are the defaults; stored and unreadable, they are an error.

import { z } from "../zod.ts";
import { DEFAULT_SETTINGS } from "./defaults.ts";
import type { Settings, SettingsRead } from "./defaults.ts";
import { checkFolder } from "./folder.ts";

export const SettingsSchema = z.object({
  folder: z.string().refine((folder) => checkFolder(folder).ok, "not a folder under Downloads"),
  maskByDefault: z.boolean(),
  imageFormat: z.enum(["png", "jpeg"]),
  // Settings saved before this one existed read with its default.
  cleanShots: z.boolean().default(DEFAULT_SETTINGS.cleanShots),
  surface: z.enum(["panel", "popup", "widget"]).default(DEFAULT_SETTINGS.surface),
}) satisfies z.ZodType<Settings>;

async function read(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get("settings");
  if (settings === undefined) {
    return DEFAULT_SETTINGS;
  }
  const parsed = SettingsSchema.safeParse(settings);
  if (!parsed.success) {
    throw new Error(`The stored settings are unreadable: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

// Kept in memory so a capture never waits on a storage read: a typed field's screenshot races the page change.
let current: Promise<Settings> | null = null;

/** The settings, read once and kept until storage changes them. */
export function loadSettings(): Promise<Settings> {
  current ??= read();
  return current;
}

/** The settings, or why the stored ones do not read, as the pages need to tell the two apart. */
export function readSettings(): Promise<SettingsRead> {
  return loadSettings().then(
    (settings) => ({ readable: true, settings }),
    (error: unknown) => ({
      readable: false,
      detail: error instanceof Error ? error.message : String(error),
    }),
  );
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "settings" in changes) {
    current = null;
  }
});

/** Saves settings a page sent, after the same check the folder field shows; the folder as `chrome.downloads` takes it. */
export async function saveSettings(settings: Settings): Promise<Settings> {
  const checked = checkFolder(settings.folder);
  if (!checked.ok) {
    throw new Error(checked.reason);
  }
  const saved: Settings = { ...settings, folder: checked.folder };
  await chrome.storage.local.set({ settings: saved });
  current = Promise.resolve(saved);
  return saved;
}
