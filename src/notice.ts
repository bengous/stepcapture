// The one message Stepcapture shows in a page. It never takes a click, and it is taken off before anything is
// described or captured: it must not show in a step's or a card's DOM or screenshot.
import { showOnTop, topLayerElement } from "./top-layer.ts";

const NOTICE_MS = 4000;

const notice = topLayerElement(
  "position:fixed;right:16px;bottom:16px;pointer-events:none;max-width:420px;padding:10px 14px;border-radius:6px;background:#1d2733;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)",
);
notice.setAttribute("role", "status");
notice.dataset["stepcaptureNotice"] = "";
let timer: ReturnType<typeof setTimeout> | undefined;

export function hideNotice(): void {
  clearTimeout(timer);
  notice.remove();
}

/** Shows `text` for a few seconds, or until hidden when `lasting`. */
export function showNotice(text: string, lasting = false): void {
  notice.textContent = text;
  showOnTop(notice);
  clearTimeout(timer);
  if (!lasting) {
    timer = setTimeout(hideNotice, NOTICE_MS);
  }
}
