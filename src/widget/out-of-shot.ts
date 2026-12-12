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
  known = working.catch(() => {
    // Failing to work it out leaves it shown nowhere: a capture then waits on no widget, as before any was sent.
  });
}

/**
 * How long a capture asks again while no page answers: between two documents, as a page replaces another, the new one's
 * recorder does not listen yet and the screen may still show the old one, with its widget. A tab that answers none of
 * it has no recorder, and so no widget (a page of the browser).
 */
const NO_ANSWER_WAIT_MS = 1000;
const ASK_AGAIN_MS = 20;

/** The document that answered (`widgetCapturing`), or `null` when none did. */
function tell(tabId: number, on: boolean): Promise<string | null> {
  const message: PageMessage = { type: "capturing", on };
  return chrome.tabs.sendMessage<PageMessage, unknown>(tabId, message, { frameId: 0 }).then(
    (reply) => (typeof reply === "string" ? reply : null),
    // No recorder listens there now: the tab is between two documents, or shows a page without one.
    () => null,
  );
}

/** The document that took the widget off, asked again while none answers, until `until`. */
async function takenOffIn(tabId: number, until: number): Promise<string | null> {
  const document = await tell(tabId, true);
  if (document !== null || Date.now() >= until) {
    return document;
  }
  await new Promise((resolve) => {
    setTimeout(resolve, ASK_AGAIN_MS);
  });
  return takenOffIn(tabId, until);
}

const LATE = Symbol("late");

/**
 * Takes the widget off the tab's screen, if it shows there, and gives what brings it back once the capture is taken.
 * It throws when the page did not say in time that the widget is off: the capture would show it. What brings it back
 * throws when another document answers than the one that took it off: the page was replaced during the capture, and
 * the new one may have been drawn with its widget, so the capture is taken again.
 */
export async function widgetOff(tabId: number | undefined): Promise<() => Promise<void>> {
  await known;
  if (tabId === undefined || tabId !== shownIn) {
    // No widget is taken off: none to bring back.
    return () => Promise.resolve();
  }
  const off = await Promise.race([
    takenOffIn(tabId, Date.now() + NO_ANSWER_WAIT_MS),
    new Promise<typeof LATE>((resolve) => {
      setTimeout(() => {
        resolve(LATE);
      }, WIDGET_OFF_WAIT_MS);
    }),
  ]);
  if (off === LATE) {
    void tell(tabId, false);
    throw new Error(
      "the page did not take the Stepcapture widget off in time: the screenshot would show it",
    );
  }
  return async () => {
    if ((await tell(tabId, false)) !== off) {
      throw new Error(
        "the page was replaced during the capture: the screenshot may show the Stepcapture widget",
      );
    }
  };
}
