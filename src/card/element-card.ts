import { cardMarkdown } from "../export/report.ts";
import type { Session } from "../export/session.ts";
import type { Box, Card, CardImage, PngDataUrl, Replies } from "../messages.ts";
// The element card on the service worker's side: the screenshot around the element with the element outlined, and
// the card's text; the files a page that refuses the clipboard gets instead are `card-files.ts`.
import { coverDrawing, redrawn } from "../screenshots/canvas.ts";
import type { Covers } from "../screenshots/covers.ts";
import { capture, coversFor } from "../screenshots/shots.ts";
import { loadSettings } from "../settings/settings.ts";
import { PAGE } from "../theme/palette.ts";
import { contextRegion, topFrameTab } from "./card-region.ts";

const OUTLINE_PX = 3;
/** The thin line around the outline, so that it shows on a light page as on a dark one. */
const EDGE_PX = 1;

/**
 * The screenshot cut to the element's surroundings, the fields that show a masked value covered, the element
 * outlined on the image, never on the page.
 */
export function crop(
  screenshot: string,
  box: Box,
  covers: Covers | null = null,
): Promise<PngDataUrl> {
  return redrawn(screenshot, ({ width, height }) => {
    const scale = width / box.viewportWidth;
    const region = contextRegion(box, height / scale);
    const cover =
      covers === null
        ? null
        : coverDrawing(covers, width / covers.viewportWidth, {
            left: Math.round(region.left * scale),
            top: Math.round(region.top * scale),
          });
    return {
      type: "image/png",
      region: {
        left: Math.round(region.left * scale),
        top: Math.round(region.top * scale),
        width: Math.round(region.width * scale),
        height: Math.round(region.height * scale),
      },
      draw: (context) => {
        cover?.(context);
        const rect = [
          (box.left - region.left) * scale,
          (box.top - region.top) * scale,
          box.width * scale,
          box.height * scale,
        ] as const;
        context.strokeStyle = PAGE.cardOutlineEdge;
        context.lineWidth = (OUTLINE_PX + 2 * EDGE_PX) * scale;
        context.strokeRect(...rect);
        context.strokeStyle = PAGE.cardOutline;
        context.lineWidth = OUTLINE_PX * scale;
        context.strokeRect(...rect);
      },
    };
  });
}

/** A card masks typed values as the recording does, in any tab; with no recording, as the settings say. */
export function cardMasks(session: Session | null): Promise<boolean> {
  if (session !== null) {
    return Promise.resolve(session.maskValues);
  }
  return loadSettings().then(
    (settings) => settings.maskByDefault,
    () => true,
  );
}

export async function renderCard(
  card: Card,
  box: Box,
  sender: chrome.runtime.MessageSender,
  session: Session | null,
): Promise<Replies["card"]> {
  const tab = topFrameTab(sender);
  let image: CardImage;
  try {
    const taken = await capture(tab);
    const maskValues = await cardMasks(session);
    image = {
      image: await crop(taken.png, box, await coversFor(taken, maskValues)),
      imageError: null,
    };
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

/** Says on the tab's toolbar icon why a shortcut did nothing there, where no popup is open to say it; `null` clears it. */
export async function warnOnIcon(tabId: number, why: string | null): Promise<void> {
  if (why !== null) {
    console.warn("stepcapture:", why);
  }
  await chrome.action.setBadgeBackgroundColor({ tabId, color: PAGE.badge });
  await chrome.action.setBadgeTextColor({ tabId, color: PAGE.badgeText });
  await chrome.action.setBadgeText({ tabId, text: why === null ? "" : "!" });
  await chrome.action.setTitle({
    tabId,
    title: why === null ? "Stepcapture" : `Stepcapture : ${why}`,
  });
}
