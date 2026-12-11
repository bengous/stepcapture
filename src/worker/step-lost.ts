// A step the service worker could not keep, said on the toolbar icon of the tab it came from: the page that sent it
// has no one to tell. The warning belongs to the recording, whose export misses that step: it stays through the
// shortcuts, whose own warnings it comes back after, until a new recording starts or the recording is cleared.
// `chrome.storage.local` keeps it under `stepLost`, since the service worker does not outlive a long recording.
import { warnOnIcon } from "../card/element-card.ts";
import { z } from "../zod.ts";

const StepLostSchema = z.object({ tabId: z.int(), why: z.string() });

async function standing(): Promise<z.infer<typeof StepLostSchema> | null> {
  const { stepLost } = await chrome.storage.local.get("stepLost");
  return StepLostSchema.safeParse(stepLost).data ?? null;
}

/**
 * Waits for a step of tab `tabId` to be added, from its page or a navigation; one that fails is said on the tab's icon,
 * with why, until its recording is replaced or cleared, and the failure goes on to the caller.
 */
export async function saidIfLost(tabId: number, adding: Promise<void>): Promise<void> {
  try {
    await adding;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const why = `une étape n'a pas pu être enregistrée (${reason}).`;
    await chrome.storage.local.set({ stepLost: { tabId, why } });
    await warnOnIcon(tabId, why);
    throw error;
  }
}

/** What the tab's icon says once a shortcut's own warning is cleared: the lost step of its recording, or nothing. */
export async function standingWarning(tabId: number): Promise<string | null> {
  const lost = await standing();
  return lost?.tabId === tabId ? lost.why : null;
}

/** Takes the warning off, as the recording it belongs to is replaced or cleared. */
export async function forgetStepLost(): Promise<void> {
  const lost = await standing();
  if (lost !== null) {
    await chrome.storage.local.remove("stepLost");
    // A tab closed since takes its icon's warning with it.
    await warnOnIcon(lost.tabId, null).catch(() => {
      // Nothing is left to take off.
    });
  }
}
