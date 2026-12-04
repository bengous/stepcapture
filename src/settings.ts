// The tester's settings as `chrome.storage.local` holds them, under `settings`; never `storage.sync`, which would send
// them to the browser vendor's servers. Absent, they are the defaults; stored and unreadable, they are an error.

import { DEFAULT_SETTINGS } from "./defaults.ts";
import type { Settings } from "./defaults.ts";
import { checkFolder } from "./folder.ts";
import { z } from "./zod.ts";

export const SettingsSchema = z.object({
  folder: z.string().refine((folder) => checkFolder(folder).ok, "not a folder under Downloads"),
  maskByDefault: z.boolean(),
  imageFormat: z.enum(["png", "jpeg"]),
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

/** The settings, read once and kept; a failed read is not kept, so the next call reads again. */
export function loadSettings(): Promise<Settings> {
  if (current === null) {
    const reading: Promise<Settings> = read().catch((error: unknown) => {
      if (current === reading) {
        current = null;
      }
      throw error;
    });
    current = reading;
  }
  return current;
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
