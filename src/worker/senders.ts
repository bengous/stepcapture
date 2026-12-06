// Who may ask the service worker what: a page's content script reports steps and where its fields are, and asks for
// element cards; only the extension's own pages start, stop, export or change the settings.
import type { Request, RequestOf } from "../messages.ts";

export type PageRequest = RequestOf<"status" | "step" | "fields" | "card" | "save-card">;

const PAGE_REQUESTS: ReadonlySet<Request["type"]> = new Set([
  "status",
  "step",
  "fields",
  "card",
  "save-card",
]);

export function isPageRequest(message: Request): message is PageRequest {
  return PAGE_REQUESTS.has(message.type);
}

/** The popup or the settings page: a content script shares the extension's id but sends from the page's URL. */
export function fromExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return sender.url?.startsWith(chrome.runtime.getURL("")) === true;
}
