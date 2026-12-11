import { warnOnIcon } from "../card/element-card.ts";
// The extension's keyboard commands, and the copy pointing the popup starts too. No popup is open when a key is
// pressed: a command that can do nothing says why on the toolbar icon of the tab.
import { COPY_COMMAND, PICK_COMMAND } from "../commands.ts";
import type { Session } from "../export/session.ts";
import type { PageMessage } from "../messages.ts";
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
