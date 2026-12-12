import { warnOnIcon } from "../card/element-card.ts";
// The extension's keyboard commands, and the copy pointing the popup starts too. No popup is open when a key is
// pressed: a command that can do nothing says why on the toolbar icon of the tab.
import { COPY_COMMAND, PICK_COMMAND } from "../commands.ts";
import type { Session } from "../export/session.ts";
import type { PageMessage } from "../messages.ts";
import { endIfTabGone } from "./recorded-tab.ts";
import { standingWarning } from "./step-lost.ts";

const NO_RECORDING = "aucun enregistrement en cours : démarrez-en un d'abord.";
const UNREACHABLE =
  "cette page n'accepte pas l'extension (page du navigateur, ou onglet ouvert avant son installation : rechargez-le).";

export interface ShortcutWork {
  readonly recording: () => Promise<Session | null>;
  readonly pick: () => Promise<void>;
}

export async function tellPage(
  tabId: number,
  message: PageMessage,
  frameId?: number,
): Promise<void> {
  await (frameId === undefined
    ? chrome.tabs.sendMessage<PageMessage>(tabId, message)
    : chrome.tabs.sendMessage<PageMessage>(tabId, message, { frameId }));
}

/** How long the end of a recording waits for the page to write the field still being typed in. */
const SETTLE_WAIT_MS = 5000;

/**
 * Has the page write the field still being typed in (the widget's Terminer leaves it focused) as the recording's last
 * step, under its rules. Waited for outside the write lock, which that step needs to be stored. The first answer ends
 * the wait: only a frame with a field still typed in, changed since it took the focus, answers, and a frame left for
 * another sent its field's `change` then. A step sent past the wait (a page that froze) comes before the page hears
 * the end, and `stop` resolves only once every frame has heard it: the step finds the recording ended.
 */
export async function settleTyping(session: Session | null): Promise<void> {
  if (session?.recording !== true) {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    tellPage(session.tabId, { type: "settle" }).catch(() => {
      // No frame types in a field (each stays silent), or no recorder listens there: nothing is left to write.
    }),
    new Promise((resolve) => {
      timer = setTimeout(resolve, SETTLE_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
}

async function activeTabId(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    throw new Error("No active tab.");
  }
  return tab.id;
}

/** Starts the copy pointing in the tab's top frame; a page without the recorder says so on the icon, and throws. */
async function pointToCopy(tabId: number): Promise<void> {
  await warnOnIcon(tabId, await standingWarning(tabId));
  try {
    await tellPage(tabId, { type: "copy" }, 0);
  } catch {
    await warnOnIcon(tabId, UNREACHABLE);
    throw new Error(`Stepcapture : ${UNREACHABLE}`);
  }
}

/** The popup's "Capturer un élément": the pointing starts in the tab the popup was opened over. */
export async function copyInActiveTab(): Promise<null> {
  await pointToCopy(await activeTabId());
  return null;
}

/** "Pointer un résultat attendu": the pointing starts in the recorded tab, brought to the front. */
export async function pick(): Promise<void> {
  const session = await endIfTabGone();
  if (session === null || !session.recording) {
    throw new Error("Start a recording first.");
  }
  await chrome.tabs.update(session.tabId, { active: true });
  await tellPage(session.tabId, { type: "pick" }, 0);
}

/** Cancels a pointing in the recorded tab, or the card it opened; with no recording, there is none to cancel. */
export async function unpick(): Promise<void> {
  // No session to read is no pointing to cancel.
  const session = await endIfTabGone().catch(() => null);
  if (session !== null) {
    await tellPage(session.tabId, { type: "unpick" }, 0).catch(() => {
      // A page without the recorder has no pointing to cancel.
    });
  }
}

export async function runShortcut(command: string, work: ShortcutWork): Promise<void> {
  const tabId = await activeTabId();
  if (command === COPY_COMMAND) {
    await pointToCopy(tabId).catch(() => {
      // Said on the toolbar icon already: a shortcut has no popup to tell.
    });
  } else if (command === PICK_COMMAND) {
    await warnOnIcon(tabId, await standingWarning(tabId));
    const session = await work.recording();
    await (session?.recording === true
      ? work.pick().catch(() => warnOnIcon(session.tabId, UNREACHABLE))
      : warnOnIcon(tabId, NO_RECORDING));
  }
}
