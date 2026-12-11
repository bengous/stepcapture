// The widget in the recorded page, as the service worker runs it: it shows in the top frame of the recorded tab while
// the settings choose it and a recording is kept, until the tester leaves it for this recording. The service worker
// alone decides where it shows, sends it what to show as the recording changes, and answers its buttons.
import { exportState } from "../export/export.ts";
import type { Session } from "../export/session.ts";
import { WidgetPlaceSchema } from "../messages.ts";
import type { RequestOf, WidgetPlace, WidgetView } from "../messages.ts";
import { loadSettings } from "../settings/settings.ts";
import { markWidget, widgetKnownOnce } from "../widget/out-of-shot.ts";
import { FIRST_PLACE, widgetView } from "../widget/view.ts";
import { z } from "../zod.ts";
import { tellPage } from "./run-command.ts";
import { load } from "./storage.ts";

/** What `chrome.storage.local` keeps of the widget, under `widget`: where it stands, and the recording it was left for. */
const KeptSchema = z.object({
  place: WidgetPlaceSchema,
  /** The `startedAt` of the recording the tester took the widget off for. */
  dismissed: z.string().nullable(),
});
type Kept = z.infer<typeof KeptSchema>;

async function kept(): Promise<Kept> {
  const { widget } = await chrome.storage.local.get("widget");
  const parsed = KeptSchema.safeParse(widget);
  return parsed.success ? parsed.data : { place: FIRST_PLACE, dismissed: null };
}

async function keep(next: Kept): Promise<void> {
  await chrome.storage.local.set({ widget: next });
}

/** The tab and what its top frame shows, or `null` when no tab shows the widget. */
async function shownNow(): Promise<{ readonly tabId: number; readonly view: WidgetView } | null> {
  // Unreadable settings or recording show no widget: the popup and the side panel say why.
  const [settings, session, widget] = await Promise.all([
    loadSettings().catch(() => null),
    load().catch((): Session | null => null),
    kept(),
  ]);
  if (
    settings?.surface !== "widget" ||
    session === null ||
    widget.dismissed === session.startedAt
  ) {
    return null;
  }
  const exported = await exportState().catch(() => null);
  return { tabId: session.tabId, view: widgetView(session, widget.place, exported) };
}

/** The tab the service worker last sent the widget to. */
let lastTab: number | null = null;

async function push(): Promise<void> {
  const shown = await shownNow();
  if (lastTab !== null && lastTab !== shown?.tabId) {
    markWidget(lastTab, false);
    await tellPage(lastTab, { type: "widget", view: null }, 0).catch(() => {});
  }
  lastTab = shown?.tabId ?? null;
  if (shown !== null) {
    markWidget(shown.tabId, true);
    await tellPage(shown.tabId, { type: "widget", view: shown.view }, 0).catch(() => {});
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
  if (shown?.tabId !== sender.tab.id) {
    return null;
  }
  markWidget(shown.tabId, true);
  return shown.view;
}

/** What the widget asks is heard only from where it shows: the top frame of the recorded tab, with the widget chosen. */
async function fromWidget(sender: chrome.runtime.MessageSender): Promise<boolean> {
  if (sender.frameId !== 0 || sender.tab?.id === undefined) {
    return false;
  }
  return (await shownNow())?.tabId === sender.tab.id;
}

export interface WidgetWork {
  readonly pick: () => Promise<void>;
  readonly stop: () => Promise<void>;
  readonly resume: () => Promise<void>;
  readonly export: () => Promise<unknown>;
}

/** Runs what a widget button asks; a widget that does not show there is refused. */
export async function widgetAction(
  message: RequestOf<"widget">,
  sender: chrome.runtime.MessageSender,
  work: WidgetWork,
): Promise<null> {
  if (!(await fromWidget(sender))) {
    throw new Error("No Stepcapture widget shows in this page.");
  }
  switch (message.action) {
    case "pick":
      await work.pick();
      break;
    case "stop":
      await work.stop();
      break;
    case "resume":
      await work.resume();
      break;
    case "export":
      await work.export();
      break;
    case "dismiss": {
      const session = await load();
      await keep({ ...(await kept()), dismissed: session?.startedAt ?? null });
      break;
    }
    default: {
      const unknown: never = message.action;
      throw new Error(`Unknown widget action: ${JSON.stringify(unknown)}`);
    }
  }
  return null;
}

/** Keeps where the tester left the widget, for the next page and the next recording. */
export async function widgetPlace(
  place: WidgetPlace,
  sender: chrome.runtime.MessageSender,
): Promise<null> {
  if (await fromWidget(sender)) {
    await keep({ ...(await kept()), place });
  }
  return null;
}

chrome.storage.onChanged.addListener((changes, area) => {
  // The place alone changes as the tester drags: the widget that sent it already stands there.
  const placeOnly =
    Object.keys(changes).length === 1 &&
    "widget" in changes &&
    KeptSchema.safeParse(changes["widget"]?.newValue).data?.dismissed ===
      KeptSchema.safeParse(changes["widget"]?.oldValue).data?.dismissed;
  if (
    area === "local" &&
    !placeOnly &&
    ["session", "export", "settings", "widget"].some((key) => key in changes)
  ) {
    pushSoon();
  }
});

/** Where the widget shows, worked out as the service worker starts: it remembers nothing from its last run. */
async function learnWhereShown(): Promise<void> {
  const shown = await shownNow();
  if (shown !== null) {
    lastTab = shown.tabId;
    markWidget(shown.tabId, true);
  }
}

// A capture waits until it is known.
// oxlint-disable-next-line unicorn/prefer-top-level-await -- a service worker refuses a module with top-level await
widgetKnownOnce(learnWhereShown());
