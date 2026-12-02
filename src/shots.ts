// The screenshot of each step, taken of the recorded tab by the service worker.
import type { StoredShots } from "./messages.ts";
import type { Shot, ShotKey, StepDraft } from "./session.ts";

// What a click or a choice sets off shows only a moment later.
const SHOT_DELAY_MS = 350;
// Chrome refuses more than two captureVisibleTab calls per second.
const SHOT_SPACING_MS = 600;

// How far back a page change counts against a capture: the change and the step that precedes it reach the service
// worker in either order.
const PAGE_CHANGE_MARGIN_MS = 300;

let nextShotAt = 0;
const pageChangedAt = new Map<number, number>();
// The tab as it looked while the tester typed in a field. That field becomes a step only once it is left, often by
// the click or the Enter that changes the page: by then a capture shows the next page.
let whileTyping: Promise<string> | null = null;
let typingWaits = false;
let typingEpoch = 0;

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

async function visibleTab(tabId: number): Promise<chrome.tabs.Tab> {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active) {
    throw new Error("the recorded tab was not the visible one");
  }
  return tab;
}

/** A capture during a repaint can fail with "image readback failed": it is tried once more. */
async function capture(tabId: number): Promise<string> {
  const { windowId } = await visibleTab(tabId);
  const once = async (): Promise<string> => {
    await slot();
    return chrome.tabs.captureVisibleTab(windowId, { format: "png" });
  };
  return once().catch(once);
}

/** Notes that a tab started loading or changed its address: what it shows from now on is another page. */
export function notePageChange(tabId: number): void {
  pageChangedAt.set(tabId, Date.now());
}

/** Stores a capture as the screenshot of a step, or says why there is none. */
export async function stored(capturing: Promise<string>): Promise<Shot> {
  try {
    const dataUrl = await capturing;
    const shot: ShotKey = `shot:${crypto.randomUUID()}`;
    await chrome.storage.local.set<StoredShots>({ [shot]: dataUrl });
    return { shot, shotError: null };
  } catch (error) {
    return { shot: null, shotError: error instanceof Error ? error.message : String(error) };
  }
}

/** Drops the capture kept for the field being typed in, and the one still waiting for its turn. */
export function forgetTyping(): void {
  whileTyping = null;
  typingEpoch += 1;
}

/** Keeps a capture of the tab for the field being typed in; the page asks as the tester types. */
export async function noteTyping(tabId: number): Promise<void> {
  if (typingWaits) {
    return;
  }
  typingWaits = true;
  const epoch = typingEpoch;
  await slot();
  typingWaits = false;
  if (epoch !== typingEpoch) {
    return;
  }
  const capturing = visibleTab(tabId).then(({ windowId }) =>
    chrome.tabs.captureVisibleTab(windowId, { format: "png" }),
  );
  whileTyping = capturing;
  // Read when the field becomes a step, which then falls back on a capture of its own.
  capturing.catch(() => {});
}

/**
 * The tab as a typed field left it. A capture taken now is exact unless the page changed meanwhile, as it does when
 * the field is left by the Enter or the click that submits it: the capture kept while typing then stands in, which
 * may miss the last characters.
 */
async function typedFieldCapture(tabId: number): Promise<string> {
  const arrivedAt = Date.now();
  const typed = whileTyping;
  forgetTyping();
  const fresh = capture(tabId);
  if (typed === null) {
    return fresh;
  }
  const exact = await fresh.then(
    () => (pageChangedAt.get(tabId) ?? 0) < arrivedAt - PAGE_CHANGE_MARGIN_MS,
    () => false,
  );
  return exact ? fresh : typed.catch(() => fresh);
}

/**
 * Starts the capture for a step of this kind, to call as the step arrives: the page after the action, or for a typed
 * field the page as it was typed.
 */
export function captureFor(kind: StepDraft["kind"], tabId: number): Promise<string> {
  const capturing =
    kind === "fill" ? typedFieldCapture(tabId) : sleep(SHOT_DELAY_MS).then(() => capture(tabId));
  // Awaited by `stored`, later: a step waits its turn behind the ones before it.
  capturing.catch(() => {});
  return capturing;
}
