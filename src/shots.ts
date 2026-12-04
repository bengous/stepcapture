// The screenshot of each step, taken of the recorded tab by the service worker.
import type { StoredShots } from "./messages.ts";
import type { Shot, ShotKey, StepDraft } from "./session.ts";
import { loadSettings } from "./settings.ts";

// What a click or a choice sets off shows only a moment later.
const SHOT_DELAY_MS = 350;
// Chrome refuses more than two captureVisibleTab calls per second.
const SHOT_SPACING_MS = 600;
let nextShotAt = 0;
const JPEG_QUALITY = 0.9;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Waits for the next moment Chrome accepts a capture, and takes it. */
async function slot(): Promise<void> {
  const at = Math.max(Date.now(), nextShotAt);
  nextShotAt = at + SHOT_SPACING_MS;
  await sleep(at - Date.now());
}

type Tab = Pick<chrome.tabs.Tab, "windowId" | "active">;

/** A capture during a repaint can fail with "image readback failed": it is tried once more. */
export function capture(tab: Tab): Promise<string> {
  const once = async (): Promise<string> => {
    if (!tab.active) {
      throw new Error("the recorded tab was not the visible one");
    }
    await slot();
    return chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  };
  return once().catch(once);
}

function base64Of(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let at = 0; at < bytes.length; at += 0x80_00) {
    chunks.push(String.fromCodePoint(...bytes.subarray(at, at + 0x80_00)));
  }
  return btoa(chunks.join(""));
}

/** A PNG capture as a JPEG data URL. */
async function jpegOf(png: string): Promise<string> {
  const binary = atob(png.slice(png.indexOf(",") + 1));
  const bytes = Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("no 2D canvas to encode the JPEG");
  }
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY });
  return `data:image/jpeg;base64,${base64Of(new Uint8Array(await jpeg.arrayBuffer()))}`;
}

/**
 * Stores a capture as the screenshot of a step, in the format the settings ask, or says why there is none. The
 * capture itself is always a PNG taken before any settings read; a JPEG is encoded from it afterwards.
 */
export async function stored(capturing: Promise<string>): Promise<Shot> {
  try {
    const png = await capturing;
    const { imageFormat } = await loadSettings();
    const dataUrl = imageFormat === "jpeg" ? await jpegOf(png) : png;
    const shot: ShotKey = `shot:${crypto.randomUUID()}`;
    await chrome.storage.local.set<StoredShots>({ [shot]: dataUrl });
    return { shot, shotError: null };
  } catch (error) {
    return { shot: null, shotError: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Starts the capture for a step of this kind in the tab it comes from, to call the moment the step arrives. A click
 * or a choice is shown a moment later, with what it set off. A typed field is shown at once: it becomes a step only
 * when it is left, often by the Enter or the click that changes the page, and the capture has to come before that.
 */
export function captureFor(kind: StepDraft["kind"], tabId: number, tab: Tab): Promise<string> {
  const capturing =
    kind === "fill"
      ? capture(tab)
      : sleep(SHOT_DELAY_MS).then(async () => capture(await chrome.tabs.get(tabId)));
  // Awaited by `stored`, later: a step waits its turn behind the ones before it.
  capturing.catch(() => {});
  return capturing;
}
