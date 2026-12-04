// The element card on the service worker's side: the screenshot around the element with the element outlined, the
// card's text, and the files a page that refuses the clipboard gets instead.
import { redrawn } from "./canvas.ts";
import { contextRegion, topFrameTab } from "./card-region.ts";
import type { Box, Card, CardImage, PngDataUrl, Replies, RequestOf } from "./messages.ts";
import { cardMarkdown, folderName } from "./report.ts";
import type { Session } from "./session.ts";
import { loadSettings } from "./settings.ts";
import { capture } from "./shots.ts";

const OUTLINE_PX = 3;
const OUTLINE = "#e03131";
const IMAGE_FILE = "element.png";

/** The screenshot cut to the element's surroundings, the element outlined on the image, never on the page. */
export function crop(screenshot: string, box: Box): Promise<PngDataUrl> {
  return redrawn(screenshot, ({ width, height }) => {
    const scale = width / box.viewportWidth;
    const region = contextRegion(box, height / scale);
    return {
      type: "image/png",
      region: {
        left: Math.round(region.left * scale),
        top: Math.round(region.top * scale),
        width: Math.round(region.width * scale),
        height: Math.round(region.height * scale),
      },
      draw: (context) => {
        context.strokeStyle = OUTLINE;
        context.lineWidth = OUTLINE_PX * scale;
        context.strokeRect(
          (box.left - region.left) * scale,
          (box.top - region.top) * scale,
          box.width * scale,
          box.height * scale,
        );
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

/** Downloads the card under the export folder, which it answers; the same element saved within the same second is the same card. */
export async function saveCard(
  { card, image, imageError }: RequestOf<"save-card">,
  sender: chrome.runtime.MessageSender,
): Promise<Replies["save-card"]> {
  topFrameTab(sender);
  const { role, tag, name } = card.target.description;
  const { folder } = await loadSettings();
  const cardFolder = `${folder}/${folderName({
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
      filename: `${cardFolder}/element.md`,
      url: `data:text/markdown;charset=utf-8,${encodeURIComponent(text)}`,
    },
    ...(image === null ? [] : [{ filename: `${cardFolder}/${IMAGE_FILE}`, url: image }]),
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
