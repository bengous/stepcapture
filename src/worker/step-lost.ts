// A step the service worker could not keep, said on the toolbar icon of the tab it came from, and where the tester
// follows the recording (the popup, the side panel, the widget): the page that sent it has no one to tell. The warning
// belongs to the recording, whose export misses that step: it stays through the shortcuts, whose own warnings it comes
// back after, and through the tab's navigations, which reset its icon, until a new recording starts or the recording
// is cleared. `chrome.storage.local` keeps it under `stepLost`, since the service worker does not outlive a long
// recording; the worker keeps it too, for a storage that refuses the warning as it refused the step.
import { warnOnIcon } from "../card/element-card.ts";
import type { Session } from "../export/session.ts";
import { z } from "../zod.ts";
import { load, serial } from "./storage.ts";

// A warning stored by an earlier version, with no `reason`, reads as none: its recording was made before the update.
const StepLostSchema = z.object({ tabId: z.int(), reason: z.string() });

/** The icon's sentence, after the extension's name. */
const onIcon = (reason: string): string => `une étape n'a pas pu être enregistrée (${reason}).`;

let lostHere: z.infer<typeof StepLostSchema> | null = null;

async function standing(): Promise<z.infer<typeof StepLostSchema> | null> {
  const { stepLost } = await chrome.storage.local.get("stepLost");
  return StepLostSchema.safeParse(stepLost).data ?? lostHere;
}

/**
 * Waits for a step of recording `of` to be added, from its page or a navigation; one that fails is said on the tab's
 * icon, with why, until its recording is replaced or cleared, and the failure goes on to the caller. The warning is
 * written under the write lock, and only while that recording is still the one stored: one cleared or replaced
 * meanwhile took it with it.
 */
export async function saidIfLost(
  of: Pick<Session, "tabId" | "startedAt">,
  adding: Promise<void>,
): Promise<void> {
  try {
    await adding;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const { tabId } = of;
    await serial(async () => {
      if ((await load().catch(() => null))?.startedAt !== of.startedAt) {
        return;
      }
      // The icon first: the storage that refused the step may refuse this too.
      await warnOnIcon(tabId, onIcon(reason));
      lostHere = { tabId, reason };
      await chrome.storage.local.set({ stepLost: lostHere }).catch((kept: unknown) => {
        console.warn(
          "stepcapture: the lost step's warning lasts only until the tab navigates:",
          kept,
        );
      });
    });
    throw error;
  }
}

/** What the tab's icon says once a shortcut's own warning is cleared: the lost step of its recording, or nothing. */
export async function standingWarning(tabId: number): Promise<string | null> {
  const lost = await standing();
  return lost?.tabId === tabId ? onIcon(lost.reason) : null;
}

/** What the popup, the side panel and the widget say while a step of the recording is lost; `null` otherwise. */
export async function lostWarning(): Promise<string | null> {
  const lost = await standing();
  return lost === null
    ? null
    : `Une étape n'a pas pu être enregistrée (${lost.reason}). Elle manquera à l'export.`;
}

/** Takes the warning off, as the recording it belongs to is replaced or cleared. */
export async function forgetStepLost(): Promise<void> {
  const lost = await standing();
  lostHere = null;
  if (lost !== null) {
    await chrome.storage.local.remove("stepLost");
    // A tab closed since takes its icon's warning with it.
    await warnOnIcon(lost.tabId, null).catch(() => {
      // Nothing is left to take off.
    });
  }
}

/** Sets the tab's icon again once a navigation, which resets it, has loaded its page, when its recording lost a step. */
export function warnAgain(tabId: number): void {
  void standingWarning(tabId)
    .then(async (why) => {
      if (why !== null) {
        await warnOnIcon(tabId, why);
      }
    })
    .catch((error: unknown) => {
      console.warn("stepcapture: the lost step's warning could not be set again:", error);
    });
}
