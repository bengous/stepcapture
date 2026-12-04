// The element card on the service worker's side: the screenshot around the element with the element outlined, the
// card's text, and the files a page that refuses the clipboard gets instead.
import type { Box, Card, CardImage, PngDataUrl, Replies, RequestOf } from "./messages.ts";
import { cardMarkdown, folderName } from "./report.ts";
import { capture } from "./shots.ts";

const PNG_PREFIX = "data:image/png;base64,";
// Enough of the page around the element to recognise its row or section, capped so the image stays light.
const CONTEXT_X_PX = 320;
const CONTEXT_Y_PX = 120;
const MAX_WIDTH_PX = 960;
const MAX_HEIGHT_PX = 540;
const OUTLINE_PX = 3;
const OUTLINE = "#e03131";
const CHUNK = 0x80_00;
const IMAGE_FILE = "element.png";

export interface Region {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** One side of the region: centred on the element with its margin, its start shown when it is too long. */
function span(
  start: number,
  size: number,
  margin: number,
  max: number,
  limit: number,
): readonly [number, number] {
  const length = Math.min(size + 2 * margin, max, limit);
  const from = size >= max ? start : start + size / 2 - length / 2;
  return [Math.min(Math.max(0, from), limit - length), length];
}

/** The part of the visible page, in CSS pixels, that the card's image shows around the element. */
export function contextRegion(box: Box, viewportHeight: number): Region {
  if (
    box.left + box.width <= 0 ||
    box.top + box.height <= 0 ||
    box.left >= box.viewportWidth ||
    box.top >= viewportHeight
  ) {
    throw new Error("the element is outside the visible page");
  }
  const [left, width] = span(box.left, box.width, CONTEXT_X_PX, MAX_WIDTH_PX, box.viewportWidth);
  const [top, height] = span(box.top, box.height, CONTEXT_Y_PX, MAX_HEIGHT_PX, viewportHeight);
  return { left, top, width, height };
}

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

/** The screenshot cut to the element's surroundings, the element outlined on the image, never on the page. */
export async function crop(screenshot: string, box: Box): Promise<PngDataUrl> {
  const bitmap = await createImageBitmap(new Blob([bytesOf(screenshot)], { type: "image/png" }));
  const scale = bitmap.width / box.viewportWidth;
  const region = contextRegion(box, bitmap.height / scale);
  const [left, top, width, height] = [region.left, region.top, region.width, region.height].map(
    (value) => Math.round(value * scale),
  ) as [number, number, number, number];
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("no canvas to crop the screenshot");
  }
  context.drawImage(bitmap, left, top, width, height, 0, 0, width, height);
  context.strokeStyle = OUTLINE;
  context.lineWidth = OUTLINE_PX * scale;
  context.strokeRect(
    (box.left - region.left) * scale,
    (box.top - region.top) * scale,
    box.width * scale,
    box.height * scale,
  );
  const png = await canvas.convertToBlob({ type: "image/png" });
  return `${PNG_PREFIX}${base64Of(new Uint8Array(await png.arrayBuffer()))}`;
}

/**
 * The tab of a request that only the top frame's pointing sends: the card's capture shows the whole tab, which a
 * frame of another site must not obtain.
 */
export function topFrameTab(sender: chrome.runtime.MessageSender): chrome.tabs.Tab {
  if (sender.tab === undefined || sender.frameId !== 0) {
    throw new Error("Only the top frame of a tab asks for an element card.");
  }
  return sender.tab;
}

export async function renderCard(
  card: Card,
  box: Box,
  sender: chrome.runtime.MessageSender,
): Promise<Replies["card"]> {
  const tab = topFrameTab(sender);
  let image: CardImage;
  try {
    image = { image: await crop(await capture(tab), box), imageError: null };
  } catch (error) {
    image = { image: null, imageError: error instanceof Error ? error.message : String(error) };
  }
  return {
    text: cardMarkdown(
      card,
      image.image === null ? { kind: "none", error: image.imageError } : { kind: "pasted" },
    ),
    ...image,
  };
}

/** Downloads the card under `stepcapture/`; the same element saved within the same second is the same card. */
export async function saveCard(
  { card, image, imageError }: RequestOf<"save-card">,
  sender: chrome.runtime.MessageSender,
): Promise<Replies["save-card"]> {
  topFrameTab(sender);
  const { role, tag, name } = card.target.description;
  const folder = `stepcapture/${folderName({
    startedAt: new Date().toISOString(),
    name: `element ${role || tag} ${name}`,
  })}`;
  const text = cardMarkdown(
    card,
    image === null
      ? { kind: "none", error: imageError ?? "no screenshot" }
      : { kind: "file", file: IMAGE_FILE },
  );
  const files = [
    {
      filename: `${folder}/element.md`,
      url: `data:text/markdown;charset=utf-8,${encodeURIComponent(text)}`,
    },
    ...(image === null ? [] : [{ filename: `${folder}/${IMAGE_FILE}`, url: image }]),
  ];
  for (const file of files) {
    await chrome.downloads.download({ ...file, saveAs: false, conflictAction: "overwrite" });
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
