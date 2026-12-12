// The recording as `chrome.storage.local` holds it, under `session`, beside one data URL per screenshot, and the period
// of recording under way, under `run`: a new one at each start and each resume. A step, an end or a warning that
// began in one period and comes late is not another's: it is compared, under the write lock, with the period then.
// The period stays out of the recording, so that no export carries it.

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

/** The recording and its period of recording, in one read: a step arriving takes both as they are at once. */
export async function loadRun(): Promise<{
  readonly session: Session | null;
  readonly run: string | null;
}> {
  const { session, run } = await chrome.storage.local.get(["session", "run"]);
  return { session: readable(session), run: typeof run === "string" ? run : null };
}

export async function load(): Promise<Session | null> {
  return (await loadRun()).session;
}

/**
 * Saves a recording that starts or is resumed with a new period of recording, in one write, so that no instant holds
 * the one without the other (a service worker stopped between two writes would leave the older period open). Called
 * under the write lock; returns the period.
 */
export async function saveNewRun(session: Session): Promise<string> {
  const run = crypto.randomUUID();
  await chrome.storage.local.set({ session, run });
  return run;
}

function readable(session: unknown): Session | null {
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
