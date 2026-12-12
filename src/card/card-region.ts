import type { Box } from "../messages.ts";
// Where an element card may come from, and what of the page its image shows: pure, for the unit tests.
import type { Region } from "../screenshots/canvas.ts";

// Enough of the page around the element to recognise its row or section, capped so the image stays light.
const CONTEXT_X_PX = 320;
const CONTEXT_Y_PX = 120;
const MAX_WIDTH_PX = 960;
const MAX_HEIGHT_PX = 540;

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

/**
 * The tab of a request that only the top frame's pointing sends: the card's capture shows the whole tab, which a
 * frame of another site must not obtain.
 */
export function topFrameTab(
  sender: chrome.runtime.MessageSender,
): chrome.tabs.Tab & { readonly id: number } {
  const { tab } = sender;
  if (tab?.id === undefined || sender.frameId !== 0) {
    throw new Error("Only the top frame of a tab asks for an element card.");
  }
  return { ...tab, id: tab.id };
}
