// The element card on the page's side: described where the element lives, then put on the clipboard from the page,
// in the user activation of the click that chose it; a page that refuses the copy gets the card as files instead.
import { ask } from "./ask.ts";
import { targetOf } from "./element.ts";
import type { CountXPath } from "./locators.ts";
import type { Box, Card, PngDataUrl } from "./messages.ts";

export const COPIED = "Élément copié. Colle-le dans ta conversation.";
export const SAVED =
  "Cette page refuse la copie. Fiche enregistrée dans Téléchargements/stepcapture.";
const NOTICE_MS = 4000;

const notice = document.createElement("div");
notice.setAttribute("role", "status");
notice.style.cssText =
  "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;max-width:420px;padding:10px 14px;border-radius:6px;background:#1d2733;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)";
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

/** Takes the message off the page, before a new element is chosen: it must not show in its DOM or screenshot. */
export function hideNotice(): void {
  clearTimeout(noticeTimer);
  notice.remove();
}

function show(text: string): void {
  notice.textContent = text;
  document.documentElement.append(notice);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(hideNotice, NOTICE_MS);
}

/** Resolves once the page has painted what changed, so the screenshot no longer holds the highlight. */
function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

function pngOf(image: PngDataUrl): Blob {
  const binary = atob(image.slice(image.indexOf(",") + 1));
  return new Blob([Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0)], {
    type: "image/png",
  });
}

function boxOf(element: Element): Box {
  const { left, top, width, height } = element.getBoundingClientRect();
  return {
    left,
    top,
    width,
    height,
    viewportWidth: innerWidth,
  };
}

async function write(items: Record<string, Promise<Blob>>): Promise<void> {
  if (!isSecureContext) {
    throw new Error("not a secure context");
  }
  await navigator.clipboard.write([new ClipboardItem(items)]);
}

/** Describes `element`, puts its card on the clipboard, or downloads it when the page refuses, and says which. */
export async function copyCard(
  element: Element,
  count: CountXPath,
  maskValues: boolean,
): Promise<void> {
  const card: Card = {
    url: location.href,
    title: document.title,
    target: targetOf(element, count, maskValues),
  };
  const box = boxOf(element);
  const rendering = afterPaint().then(() => ask({ type: "card", card, box }));
  rendering.catch(() => {});
  const text = rendering.then(({ text: markdown }) => new Blob([markdown], { type: "text/plain" }));
  try {
    try {
      await write({
        "text/plain": text,
        "image/png": rendering.then(({ image }) =>
          image === null ? Promise.reject(new Error("no screenshot")) : pngOf(image),
        ),
      });
    } catch (error) {
      if ((await rendering).image !== null) {
        throw error;
      }
      await write({ "text/plain": text });
    }
    show(COPIED);
  } catch {
    const { image } = await rendering;
    await ask({ type: "save-card", card, image });
    show(SAVED);
  }
}

export function failed(error: unknown): void {
  show(
    `Stepcapture : fiche impossible (${error instanceof Error ? error.message : String(error)}).`,
  );
}
