// The element card on the page's side: described where the element lives, then put on the clipboard from the page,
// in the user activation of the click that chose it; a page that refuses the copy gets the card as files instead.
import { ask } from "../ask.ts";
import { targetOf } from "../element/element.ts";
import { hidingRepeats, withoutRepeats } from "../mask/mask.ts";
import type { Box, Card, PngDataUrl } from "../messages.ts";
import { showNotice } from "../recorder/notice.ts";
import type { LocateXPath } from "../xpath/locators.ts";
import { SAVING_CARD } from "./card-saved.ts";

const COPIED = "Élément copié. Collez-le dans votre conversation.";

const withoutImage = (why: string): string =>
  `Élément copié, sans image (${why}). Collez-le dans votre conversation.`;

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
  return { left, top, width, height, viewportWidth: innerWidth };
}

function write(items: Record<string, Promise<Blob>>): Promise<void> {
  if (!isSecureContext) {
    return Promise.reject(new Error("not a secure context"));
  }
  return navigator.clipboard.write([new ClipboardItem(items)]);
}

const copied = (items: Record<string, Promise<Blob>>): Promise<boolean> =>
  write(items).then(
    () => true,
    () => false,
  );

export async function copyCard(
  element: Element,
  locate: LocateXPath,
  maskValues: boolean,
): Promise<void> {
  const card: Card = {
    url: location.href,
    title: hidingRepeats(maskValues, () => withoutRepeats(document.title)),
    target: targetOf(element, locate, maskValues),
  };
  const box = boxOf(element);
  const rendering = afterPaint().then(() => ask({ type: "card", card, box }));
  const text = rendering.then(({ text: markdown }) => new Blob([markdown], { type: "text/plain" }));
  const image = rendering.then((reply) =>
    reply.image === null ? Promise.reject(new Error(reply.imageError)) : pngOf(reply.image),
  );
  for (const pending of [rendering, text, image]) {
    pending.catch(() => {
      // Read by the clipboard write, and below: a failure reaches the tester as a notice, through `failed` or without image.
    });
  }
  if (await copied({ "text/plain": text, "image/png": image })) {
    showNotice(COPIED);
    return;
  }
  const reply = await rendering;
  if (reply.image === null && (await copied({ "text/plain": text }))) {
    showNotice(withoutImage(reply.imageError));
    return;
  }
  // The worker tells the page what became of the files, maybe before it answers: the notice comes first.
  showNotice(SAVING_CARD);
  await ask({ type: "save-card", card, image: reply.image, imageError: reply.imageError });
}

export function failed(error: unknown): void {
  showNotice(
    `Stepcapture : fiche impossible (${error instanceof Error ? error.message : String(error)}).`,
  );
}
