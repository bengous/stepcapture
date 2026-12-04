// The extension's keyboard commands. No popup is open when one is pressed: one that can do nothing says why on the
// toolbar icon of the tab.
import { warnOnIcon } from "./element-card.ts";
import { COPY_COMMAND, PICK_COMMAND } from "./messages.ts";
import type { PageMessage } from "./messages.ts";
import type { Session } from "./session.ts";

const NO_RECORDING = "aucun enregistrement en cours : démarrez-en un d'abord.";
const UNREACHABLE =
  "cette page n'accepte pas l'extension (page du navigateur, ou onglet ouvert avant son installation : rechargez-le).";

export interface ShortcutWork {
  readonly recording: () => Promise<Session | null>;
  readonly pick: () => Promise<void>;
  readonly tellPage: (tabId: number, message: PageMessage, frameId: number) => Promise<void>;
}

export async function runShortcut(command: string, work: ShortcutWork): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId = tab?.id;
  if (tabId === undefined) {
    throw new Error("No active tab.");
  }
  await warnOnIcon(tabId, null);
  if (command === COPY_COMMAND) {
    await work.tellPage(tabId, { type: "copy" }, 0).catch(() => warnOnIcon(tabId, UNREACHABLE));
  } else if (command === PICK_COMMAND) {
    const session = await work.recording();
    await (session?.recording === true
      ? work.pick().catch(() => warnOnIcon(session.tabId, UNREACHABLE))
      : warnOnIcon(tabId, NO_RECORDING));
  }
}
