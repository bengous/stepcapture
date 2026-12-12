// The widget in the recorded page, as the service worker runs it: it shows in the top frame of the recorded tab while
// the settings choose it and a recording is kept, until the tester leaves it for this recording. The service worker
// alone decides where it shows, sends it what to show as the recording changes, and answers its buttons.
import { exportState } from "../export/export.ts";
import type { Session } from "../export/session.ts";
import { WidgetPlaceSchema } from "../messages.ts";
import type { RequestOf, WidgetPlace, WidgetView } from "../messages.ts";
import { loadSettings } from "../settings/settings.ts";
import type { WidgetAction } from "../widget/actions.ts";
import { widgetKnownOnce, widgetShownIn, widgetTab } from "../widget/out-of-shot.ts";
import { FIRST_PLACE, widgetView } from "../widget/view.ts";
import { z } from "../zod.ts";
import { tellPage } from "./run-command.ts";
import { lostWarning } from "./step-lost.ts";
import { load } from "./storage.ts";

// What `chrome.storage.local` keeps of the widget: where it stands (`widgetPlace`), and the `startedAt` of the recording
// the tester took it off for (`widgetDismissed`).
async function placeKept(): Promise<WidgetPlace> {
  const { widgetPlace: stored } = await chrome.storage.local.get("widgetPlace");
  return WidgetPlaceSchema.safeParse(stored).data ?? FIRST_PLACE;
}

async function dismissedFor(): Promise<string | null> {
  const { widgetDismissed } = await chrome.storage.local.get("widgetDismissed");
  return z.string().safeParse(widgetDismissed).data ?? null;
}

/** The tab and what its top frame shows, or `null` when no tab shows the widget. */
async function shownNow(): Promise<{ readonly tabId: number; readonly view: WidgetView } | null> {
  // Unreadable settings or recording show no widget: the popup and the side panel say why.
  const [settings, session, dismissed] = await Promise.all([
    loadSettings().catch(() => null),
    load().catch((): Session | null => null),
    dismissedFor(),
  ]);
  if (settings?.surface !== "widget" || session === null || dismissed === session.startedAt) {
    return null;
  }
  const [place, exported, zoom, lost] = await Promise.all([
    placeKept(),
    exportState().catch(() => null),
    // A tab already closed has no zoom: nothing shows the widget there either.
    chrome.tabs.getZoom(session.tabId).catch(() => 1),
    lostWarning(),
  ]);
  return { tabId: session.tabId, view: { ...widgetView(session, place, exported), zoom, lost } };
}

/**
 * How many times the widget's view was read to be sent: a reading a later one has started since is older, and dropped.
 * A reading past that test while the shown tab changes can still be overtaken by a later one during its two sends
 * (taking the widget off the old tab, then showing it): the later one's send then comes first.
 */
let pushes = 0;

async function push(): Promise<void> {
  pushes += 1;
  const mine = pushes;
  const shown = await shownNow();
  if (mine !== pushes) {
    return;
  }
  const was = widgetTab();
  widgetShownIn(shown?.tabId ?? null);
  if (was !== null && was !== shown?.tabId) {
    await tellPage(was, { type: "widget", view: null }, 0).catch(() => {
      // A tab closed or gone to a page without the recorder has no widget to take off.
    });
  }
  if (shown !== null) {
    await tellPage(shown.tabId, { type: "widget", view: shown.view }, 0).catch(() => {
      // A page without the recorder yet: its recorder asks for the widget as it starts (`status`).
    });
  }
}

// Several storage writes come together (a step, its screenshot): the widget is sent what they make once, a moment after.
const PUSH_DELAY_MS = 60;
let pending: ReturnType<typeof setTimeout> | undefined;

function pushSoon(): void {
  clearTimeout(pending);
  pending = setTimeout(() => {
    push().catch((error: unknown) => {
      console.warn("stepcapture: the widget could not be updated:", error);
    });
  }, PUSH_DELAY_MS);
}

/** What the recorded page's top frame is sent as it asks for its state: the widget, when it shows there. */
export async function widgetFor(sender: chrome.runtime.MessageSender): Promise<WidgetView | null> {
  if (sender.frameId !== 0 || sender.tab?.id === undefined) {
    return null;
  }
  const shown = await shownNow();
  return shown?.tabId === sender.tab.id ? shown.view : null;
}

/** What the widget asks is heard only from where it shows: the top frame of the recorded tab, with the widget chosen. */
const fromWidget = async (sender: chrome.runtime.MessageSender): Promise<boolean> =>
  (await widgetFor(sender)) !== null;

/** What the service worker does for the widget's buttons, apart from taking it off for this recording. */
type WidgetWork = Readonly<Record<Exclude<WidgetAction, "dismiss">, () => Promise<unknown>>>;

/** Runs what a widget button asks; a widget that does not show there is refused. */
export async function widgetAction(
  message: RequestOf<"widget">,
  sender: chrome.runtime.MessageSender,
  work: WidgetWork,
): Promise<null> {
  if (!(await fromWidget(sender))) {
    throw new Error("No Stepcapture widget shows in this page.");
  }
  if (message.action === "dismiss") {
    const session = await load();
    await chrome.storage.local.set({ widgetDismissed: session?.startedAt ?? null });
  } else {
    await work[message.action]();
  }
  return null;
}

/** Keeps where the tester left the widget, for the next page and the next recording. */
export async function widgetPlace(
  place: WidgetPlace,
  sender: chrome.runtime.MessageSender,
): Promise<null> {
  if (await fromWidget(sender)) {
    await chrome.storage.local.set({ widgetPlace: place });
  }
  return null;
}

// Its place changes as the tester drags it: the widget that sent it already stands there.
chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    ["session", "export", "settings", "widgetDismissed", "stepLost"].some((key) => key in changes)
  ) {
    pushSoon();
  }
});

// The tester zooms the recorded tab: the widget is drawn again at its size on the screen.
chrome.tabs.onZoomChange.addListener(({ tabId }) => {
  if (tabId === widgetTab()) {
    pushSoon();
  }
});

// Where the widget shows is worked out as the service worker starts, since it remembers nothing from its last run; a
// capture waits until it is known.
widgetKnownOnce(
  // oxlint-disable-next-line unicorn/prefer-top-level-await -- a service worker refuses a module with top-level await
  shownNow().then((shown) => {
    widgetShownIn(shown?.tabId ?? null);
  }),
);
