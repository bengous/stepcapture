// Who may ask the service worker what: a page's content script reports steps and where its fields are, and asks for
// element cards; the widget in the recorded page asks what its buttons do; only the extension's own pages start a
// recording, clear it or change the settings.
import type { Request, RequestOf } from "../messages.ts";

export type PageRequest = RequestOf<
  "status" | "step" | "fields" | "card" | "save-card" | "widget" | "widget-place"
>;

const PAGE_REQUESTS: ReadonlySet<Request["type"]> = new Set([
  "status",
  "step",
  "fields",
  "card",
  "save-card",
  // Heard only from the top frame of the recorded tab, while the settings show the widget (`src/worker/widget.ts`).
  "widget",
  "widget-place",
]);

export function isPageRequest(message: Request): message is PageRequest {
  return PAGE_REQUESTS.has(message.type);
}

/** The popup or the settings page: a content script shares the extension's id but sends from the page's URL. */
export function fromExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return sender.url?.startsWith(chrome.runtime.getURL("")) === true;
}
