// The one message Stepcapture shows in a page. It never takes a click, and it is taken off before anything is
// described or captured: it must not show in a step's or a card's DOM or screenshot.
import { PAGE } from "../theme/palette.ts";

const NOTICE_MS = 4000;

const notice = document.createElement("div");
notice.setAttribute("role", "status");
notice.dataset["stepcaptureNotice"] = "";
notice.style.cssText = `all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;max-width:420px;padding:10px 14px;border-radius:6px;background:${PAGE.noticeBackground};color:${PAGE.noticeText};font:14px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)`;
let timer: ReturnType<typeof setTimeout> | undefined;

export function hideNotice(): void {
  clearTimeout(timer);
  notice.remove();
}

/** Shows `text` for a few seconds, or until hidden when `lasting`. */
export function showNotice(text: string, lasting = false): void {
  notice.textContent = text;
  document.documentElement.append(notice);
  clearTimeout(timer);
  if (!lasting) {
    timer = setTimeout(hideNotice, NOTICE_MS);
  }
}
