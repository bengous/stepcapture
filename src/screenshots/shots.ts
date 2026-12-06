import type { Shot, ShotKey, StepDraft } from "../export/session.ts";
import type { FieldsReport, RequestOf, StoredShots } from "../messages.ts";
import { loadSettings } from "../settings/settings.ts";
// The screenshot of each step, taken of the recorded tab by the service worker, with the fields that show a masked
// value covered.
import { coverDrawing, redrawn } from "./canvas.ts";
import { coversOf } from "./covers.ts";
import type { Covers, Measured } from "./covers.ts";
import { measure } from "./measure.ts";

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

type Tab = Pick<chrome.tabs.Tab, "id" | "windowId" | "active">;

/** A capture of the tab as a PNG, and where its frames showed values around that moment. */
export interface Capture {
  readonly png: string;
  /** Measured as the capture was taken and once it was, since the page may move meanwhile. */
  readonly measured: Promise<readonly Measured[]>;
  /** The top frame's fields as it sent the step, before the page could change. */
  readonly sent: readonly FieldsReport[];
}

const NOT_LOCATED =
  "the page did not say where its fields are, and the screenshot could show a masked value: it was not kept";

/**
 * A capture during a repaint can fail with "image readback failed": it is tried once more. The frames are asked
 * where their fields are as the capture starts, without delaying it, and again once it is taken.
 */
export function capture(tab: Tab, sent: readonly FieldsReport[] = []): Promise<Capture> {
  const once = async (): Promise<Capture> => {
    if (!tab.active) {
      throw new Error("the recorded tab was not the visible one");
    }
    await slot();
    const during = tab.id === undefined ? null : measure(tab.id);
    during?.catch(() => {});
    const png = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const after = tab.id === undefined ? null : measure(tab.id);
    after?.catch(() => {});
    const measured = Promise.all([during, after]).then((moments) =>
      moments.filter((one) => one !== null),
    );
    measured.catch(() => {});
    return { png, measured, sent };
  };
  return once().catch(once);
}

/**
 * What a capture must cover: every field that shows a value with `maskValues`, else a password shown in clear. It
 * throws when the top frame did not say where its fields are and a masked value could show.
 */
export async function coversFor(taken: Capture, maskValues: boolean): Promise<Covers | null> {
  const covers = coversOf(await taken.measured, maskValues, taken.sent);
  if (covers === null && maskValues) {
    throw new Error(NOT_LOCATED);
  }
  return covers;
}

/** A PNG capture with `covers` drawn on it, as the image type asked. */
function encoded(png: string, covers: Covers | null, jpeg: boolean): Promise<string> {
  return redrawn(png, ({ width }) => ({
    ...(jpeg ? { type: "image/jpeg", quality: JPEG_QUALITY } : { type: "image/png" }),
    ...(covers === null ? {} : { draw: coverDrawing(covers, width / covers.viewportWidth) }),
  }));
}

/**
 * Stores a capture as the screenshot of a step, in the format the settings ask, the fields that show a masked value
 * covered, or says why there is none. The capture itself is always a PNG taken before any settings read; a JPEG and
 * the covers are drawn on it afterwards.
 */
export async function stored(capturing: Promise<Capture>, maskValues: boolean): Promise<Shot> {
  try {
    const taken = await capturing;
    const covers = await coversFor(taken, maskValues);
    const { imageFormat } = await loadSettings();
    const jpeg = imageFormat === "jpeg";
    const dataUrl =
      jpeg || (covers !== null && covers.rects.length > 0)
        ? await encoded(taken.png, covers, jpeg)
        : taken.png;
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
export function captureFor(
  kind: StepDraft["kind"],
  tabId: number,
  tab: Tab,
  sent: readonly FieldsReport[] = [],
): Promise<Capture> {
  const capturing =
    kind === "fill"
      ? capture(tab, sent)
      : sleep(SHOT_DELAY_MS).then(async () => capture(await chrome.tabs.get(tabId)));
  // Awaited by `stored`, later: a step waits its turn behind the ones before it.
  capturing.catch(() => {});
  return capturing;
}

/**
 * Starts the capture for a step the moment it reaches the service worker, before any storage read; `null` without a
 * tab. Only the top frame's own fields, sent with a typed field's step, are placed in the capture as they are: a
 * frame's viewport is not the tab's.
 */
export function captureOfStep(
  message: RequestOf<"step">,
  sender: chrome.runtime.MessageSender,
): Promise<Capture> | null {
  const { tab } = sender;
  if (tab?.id === undefined) {
    return null;
  }
  const sent = message.fields !== undefined && sender.frameId === 0 ? [message.fields] : [];
  return captureFor(message.step.kind, tab.id, tab, sent);
}
