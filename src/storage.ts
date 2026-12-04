// The recording as `chrome.storage.local` holds it, under `session`, beside one data URL per screenshot.

import { isShotKey, SessionSchema } from "./session.ts";
import type { Session } from "./session.ts";
import { z } from "./zod.ts";

export async function load(): Promise<Session | null> {
  const { session } = await chrome.storage.local.get("session");
  if (session === undefined) {
    return null;
  }
  const parsed = SessionSchema.safeParse(session);
  if (!parsed.success) {
    throw new Error(`The stored recording is unreadable: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export async function save(session: Session): Promise<void> {
  await chrome.storage.local.set({ session });
}

export async function removeShots(): Promise<void> {
  const keys = Object.keys(await chrome.storage.local.get(null));
  await chrome.storage.local.remove(keys.filter((key) => isShotKey(key)));
}
