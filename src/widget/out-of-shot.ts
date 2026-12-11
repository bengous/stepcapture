// The widget never shows on a screenshot: before each capture of a tab it shows in, the service worker asks the page to
// take it off, and captures once the page says it has been drawn without it; then it brings it back. The service
// worker knows which tab shows it, since it alone sends the widget there (`src/worker/widget.ts`): a tab without one is
// captured without the extra question, which a busy page would delay.
import type { PageMessage } from "../messages.ts";

/** How long a capture waits for the page to say the widget is off: a page busy for long draws its frames late. */
const WIDGET_OFF_WAIT_MS = 3000;

/** The tab the widget shows in: only the recorded tab ever shows it. */
let shownIn: number | null = null;
let known: Promise<unknown> = Promise.resolve();

/** Records the tab the service worker sends the widget to, `null` once it shows nowhere. */
export function widgetShownIn(tabId: number | null): void {
  shownIn = tabId;
}

/** The tab the widget shows in, as the service worker last sent it there. */
export const widgetTab = (): number | null => shownIn;

/** What a capture waits for before it reads where the widget shows: the service worker working it out as it starts. */
export function widgetKnownOnce(working: Promise<unknown>): void {
  // Failing to work it out leaves it shown nowhere: a capture then waits on no widget, as before any was sent.
  known = working.catch(() => {});
}

function tell(tabId: number, on: boolean): Promise<unknown> {
  const message: PageMessage = { type: "capturing", on };
  return chrome.tabs.sendMessage<PageMessage, unknown>(tabId, message, { frameId: 0 });
}

/**
 * Takes the widget off the tab's screen, if it shows there, and gives what brings it back once the capture is taken.
 * It throws when the page did not say in time that the widget is off: the capture would show it.
 */
export async function widgetOff(tabId: number | undefined): Promise<() => void> {
  await known;
  if (tabId === undefined || tabId !== shownIn) {
    return () => {};
  }
  const off = await Promise.race([
    // No recorder in the page answers (it is loading, or gone): nothing there draws the widget either.
    tell(tabId, true).catch(() => "absent" as const),
    new Promise<"late">((resolve) => {
      setTimeout(() => {
        resolve("late");
      }, WIDGET_OFF_WAIT_MS);
    }),
  ]);
  const back = (): void => {
    // The page went away meanwhile: there is nothing to bring back.
    tell(tabId, false).catch(() => {});
  };
  // `false`: the page drew a frame with the widget back on (it came back by itself, `CAPTURE_SAFETY_MS`).
  if (off === "late" || off === false) {
    back();
    throw new Error(
      "the page did not take the Stepcapture widget off in time: the screenshot would show it",
    );
  }
  // `"absent"`: no page answered, so no widget is drawn there either (a page of the browser, a page still loading).
  return back;
}
