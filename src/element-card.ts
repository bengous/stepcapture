// The element card on the service worker's side: the screenshot cropped on the element, the card's text, and the
// files a page that refuses the clipboard gets instead.
import type { Box, Card, PngDataUrl, Replies } from "./messages.ts";
import { cardMarkdown, folderName } from "./report.ts";
import { capture } from "./shots.ts";

const PNG_PREFIX = "data:image/png;base64,";
const MARGIN_PX = 16;
const CHUNK = 0x80_00;
const IMAGE_FILE = "element.png";

function bytesOf(dataUrl: string): Uint8Array<ArrayBuffer> {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  return Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);
}

function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += CHUNK) {
    binary += String.fromCodePoint(...bytes.subarray(at, at + CHUNK));
  }
  return btoa(binary);
}

/** The screenshot cut to the element and a margin around it, within the visible page. */
export async function crop(screenshot: string, box: Box): Promise<PngDataUrl> {
  const bitmap = await createImageBitmap(new Blob([bytesOf(screenshot)], { type: "image/png" }));
  const scale = bitmap.width / box.viewportWidth;
  const left = Math.max(0, Math.floor((box.left - MARGIN_PX) * scale));
  const top = Math.max(0, Math.floor((box.top - MARGIN_PX) * scale));
  const right = Math.min(bitmap.width, Math.ceil((box.left + box.width + MARGIN_PX) * scale));
  const bottom = Math.min(bitmap.height, Math.ceil((box.top + box.height + MARGIN_PX) * scale));
  if (right <= left || bottom <= top) {
    throw new Error("the element is outside the visible page");
  }
  const canvas = new OffscreenCanvas(right - left, bottom - top);
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("no canvas to crop the screenshot");
  }
  context.drawImage(
    bitmap,
    left,
    top,
    right - left,
    bottom - top,
    0,
    0,
    right - left,
    bottom - top,
  );
  const png = await canvas.convertToBlob({ type: "image/png" });
  return `${PNG_PREFIX}${base64Of(new Uint8Array(await png.arrayBuffer()))}`;
}

/** The card's text and its cropped screenshot; without a screenshot the text still goes, and says why. */
export async function renderCard(
  card: Card,
  box: Box,
  tab: chrome.tabs.Tab | undefined,
): Promise<Replies["card"]> {
  const text = cardMarkdown(card, null);
  if (tab === undefined) {
    return { text, image: null };
  }
  try {
    return { text, image: await crop(await capture(tab), box) };
  } catch (error) {
    console.warn("stepcapture: no screenshot for the element card:", error);
    return { text, image: null };
  }
}

/** Downloads the card under `stepcapture/`, in a folder of its own named by the time and the element. */
export async function saveCard(
  card: Card,
  image: PngDataUrl | null,
): Promise<Replies["save-card"]> {
  const { role, tag, name } = card.target.description;
  const folder = `stepcapture/${folderName({
    startedAt: new Date().toISOString(),
    name: `element ${role || tag} ${name}`,
  })}`;
  const text = cardMarkdown(card, image === null ? null : IMAGE_FILE);
  const files = [
    {
      filename: `${folder}/element.md`,
      url: `data:text/markdown;charset=utf-8,${encodeURIComponent(text)}`,
    },
    ...(image === null ? [] : [{ filename: `${folder}/${IMAGE_FILE}`, url: image }]),
  ];
  for (const file of files) {
    await chrome.downloads.download({ ...file, saveAs: false, conflictAction: "uniquify" });
  }
  return { folder };
}

/** Says on the tab's toolbar icon why a shortcut did nothing there, where no popup is open to say it; `null` clears it. */
export async function warnOnIcon(tabId: number, why: string | null): Promise<void> {
  if (why !== null) {
    console.warn("stepcapture:", why);
  }
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#d9480f" });
  await chrome.action.setBadgeText({ tabId, text: why === null ? "" : "!" });
  await chrome.action.setTitle({
    tabId,
    title: why === null ? "Stepcapture" : `Stepcapture : ${why}`,
  });
}
