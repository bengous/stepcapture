// The extension's keyboard commands, and the copy pointing the popup starts too. No popup is open when a key is
// pressed: a command that can do nothing says why on the toolbar icon of the tab.
import { COPY_COMMAND, PICK_COMMAND } from "./commands.ts";
import { warnOnIcon } from "./element-card.ts";
import type { PageMessage } from "./messages.ts";
import type { Session } from "./session.ts";

const NO_RECORDING = "aucun enregistrement en cours : démarrez-en un d'abord.";
const UNREACHABLE =
  "cette page n'accepte pas l'extension (page du navigateur, ou onglet ouvert avant son installation : rechargez-le).";

type TellPage = (tabId: number, message: PageMessage, frameId: number) => Promise<void>;

export interface ShortcutWork {
  readonly recording: () => Promise<Session | null>;
  readonly pick: () => Promise<void>;
  readonly tellPage: TellPage;
}

export async function activeTabId(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    throw new Error("No active tab.");
  }
  return tab.id;
}

/** Starts the copy pointing in the tab's top frame; a page without the recorder says so on the icon, and throws. */
export async function pointToCopy(tabId: number, tellPage: TellPage): Promise<void> {
  await warnOnIcon(tabId, null);
  try {
    await tellPage(tabId, { type: "copy" }, 0);
  } catch {
    await warnOnIcon(tabId, UNREACHABLE);
    throw new Error(`Stepcapture : ${UNREACHABLE}`);
  }
}

export async function runShortcut(command: string, work: ShortcutWork): Promise<void> {
  const tabId = await activeTabId();
  if (command === COPY_COMMAND) {
    await pointToCopy(tabId, work.tellPage).catch(() => {});
  } else if (command === PICK_COMMAND) {
    await warnOnIcon(tabId, null);
    const session = await work.recording();
    await (session?.recording === true
      ? work.pick().catch(() => warnOnIcon(session.tabId, UNREACHABLE))
      : warnOnIcon(tabId, NO_RECORDING));
  }
}
