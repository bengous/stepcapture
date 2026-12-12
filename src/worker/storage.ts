// The recording as `chrome.storage.local` holds it, under `session`, beside one data URL per screenshot.

import { isShotKey, SessionSchema } from "../export/session.ts";
import type { Session } from "../export/session.ts";
import { z } from "../zod.ts";

let chain: Promise<unknown> = Promise.resolve();

/** What a refusal says, as the tester reads it. */
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Runs tasks one after another: steps arrive faster than a screenshot and a storage write complete. */
export function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task);
  chain = run.catch(() => {
    // The caller of `serial` reads the failure: the chain only waits for its turn.
  });
  return run;
}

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
