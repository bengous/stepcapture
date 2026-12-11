// The widget never shows on a screenshot: before each capture of a tab it shows in, the service worker asks the page to
// take it off, and captures once the page says it has been drawn without it; then it brings it back. The service
// worker knows which tab shows it, since it alone sends the widget there (`src/worker/widget.ts`): a tab without one is
// captured without the extra question, which a busy page would delay.
import type { PageMessage } from "../messages.ts";

/** How long a capture waits for the page to say the widget is off; past that, the page is not drawing anything. */
const WIDGET_OFF_WAIT_MS = 1000;

const shown = new Set<number>();
let known: Promise<unknown> = Promise.resolve();

/** Records whether the widget shows in a tab, as the service worker sends it there. */
export function markWidget(tabId: number, showing: boolean): void {
  if (showing) {
    shown.add(tabId);
  } else {
    shown.delete(tabId);
  }
}

/** What a capture waits for before it reads `shown`: the service worker working it out as it starts. */
export function widgetKnownOnce(working: Promise<unknown>): void {
  // Failing to work it out leaves `shown` empty: a capture then waits on no widget, as before any was sent.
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
  if (tabId === undefined || !shown.has(tabId)) {
    return () => {};
  }
  const off = await Promise.race([
    // No recorder in the page answers (it is loading, or gone): nothing there draws the widget either.
    tell(tabId, true).catch(() => false),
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
  if (off === "late") {
    back();
    throw new Error(
      "the page did not take the Stepcapture widget off in time: the screenshot would show it",
    );
  }
  // `false`: no page answered, so no widget is drawn there either (a page of the browser, a page still loading).
  return back;
}
