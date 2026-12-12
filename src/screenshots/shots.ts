import type { Highlight, Shot, ShotKey, StepDraft } from "../export/session.ts";
import { LocatedSchema } from "../messages.ts";
import type { FieldsReport, Located, PageMessage, RequestOf, StoredShots } from "../messages.ts";
import { loadSettings } from "../settings/settings.ts";
import { widgetOff } from "../widget/out-of-shot.ts";
// The screenshot of each step, taken of the recorded tab by the service worker, with the fields that show a masked
// value covered.
import { JPEG_QUALITY, coverDrawing, redrawn } from "./canvas.ts";
import { coversOf } from "./covers.ts";
import type { Covers, Measured } from "./covers.ts";
import { highlightOf } from "./highlight.ts";
import { measure } from "./measure.ts";
import { turnsSpaced } from "./turns.ts";

// What a click or a choice sets off shows only a moment later.
const SHOT_DELAY_MS = 350;
// Chrome refuses more than two captureVisibleTab calls per second.
const SHOT_SPACING_MS = 600;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const slot = turnsSpaced(SHOT_SPACING_MS);

/** A capture of the tab as a PNG, and where its frames showed values around that moment. */
export type Capture = Pick<Taken, "png" | "measured"> & {
  /** The top frame's fields as it sent the step, before the page could change. */
  readonly sent: readonly FieldsReport[];
  /** Where the step's element is on the capture; `null` for a capture of no step's element. */
  readonly highlight: Promise<Highlight | null>;
};

/** The element of a step, which its frame's recorder knows by `mark`, and where a typed field was as it was left. */
export interface Spot {
  readonly mark: string;
  readonly frameId: number;
  readonly sent: Located | null;
}

/**
 * A capture of the tab as the steps it serves share it: the image and where the frames showed values, and where the
 * element of each step it was taken for is on it, asked of that step's frame as it was taken.
 */
interface Taken {
  readonly png: string;
  /** Measured as the capture was taken and once it was, in that order, since the page may move meanwhile. */
  readonly measured: Promise<readonly Measured[]>;
  readonly highlights: ReadonlyMap<Spot, Promise<Highlight | null>>;
}

// A recorder answers within milliseconds; one whose page is busy or gone is not waited for longer than this.
const WHERE_IS_WAIT_MS = 1000;

/** Where the recorder of the step's frame says its element is now; `null` when it does not answer. */
async function askWhereIs(tabId: number, { mark, frameId }: Spot): Promise<Located | null> {
  const message: PageMessage = { type: "whereIs", mark };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer: unknown = await Promise.race([
    chrome.tabs.sendMessage<PageMessage, unknown>(tabId, message, { frameId }).catch(() => null),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), WHERE_IS_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  const parsed = LocatedSchema.safeParse(answer);
  return parsed.success ? parsed.data : null;
}

const NOT_LOCATED =
  "the page did not say where its fields are, and the screenshot could show a masked value: it was not kept";
const IN_TRANSITION =
  "the page was still in a view transition, whose old view the screen showed over the new page, and the screenshot could show a masked value: it was not kept";
const MOVED_ON =
  "the page was in a view transition, and moved on before the screenshot could be taken again once it ended: it would not show this step's page, and was not kept";

// A view transition draws a snapshot of the view before a change over the document after it, which no measure of the
// document places: a capture taken during one is taken again once it ends, waited for this long at most.
const TRANSITION_WAIT_MS = 3000;
const TRANSITION_POLL_MS = 100;

/** Lets each promise fail before it is awaited, later, where its failure is read: until then, it is not unhandled. */
function awaitedLater(...promises: readonly (Promise<unknown> | null)[]): void {
  for (const promise of promises) {
    promise?.catch(() => {
      // Read where it is awaited.
    });
  }
}

/** Whether a frame said, at one of `moments`, that its page was in a view transition. */
function inTransition(moments: readonly Measured[]): boolean {
  return moments.some(({ top, others }) =>
    [top, ...others].some((report) => report?.transition === true),
  );
}

/** Whether a frame of the tab says a view transition runs in it: a light question, asked often while one does. */
async function transitionRunning(tabId: number): Promise<boolean> {
  const message: PageMessage = { type: "transition" };
  // No frame answers when none is in one: the message then fails, or gets no reply.
  const reply: unknown = await chrome.tabs
    .sendMessage<PageMessage, unknown>(tabId, message)
    .catch(() => null);
  return reply === true;
}

/** The tab's address, or `null` when it cannot be read. */
function addressOf(tabId: number): Promise<string | null> {
  return chrome.tabs.get(tabId).then(
    (tab) => tab.url ?? null,
    () => null,
  );
}

/** A capture taken once a view transition in the tab ended, and the tab's address as it was taken. */
interface Retaken {
  readonly taken: Taken;
  readonly address: string | null;
}

/** Takes a capture of the tab, asking each of `spots` where its element is on it. */
type Take = (spots: readonly Spot[]) => Promise<Taken>;

// The capture taken once the transition seen in a tab ends, while it is awaited, and the elements of the steps it is
// awaited for: every step whose capture saw that transition is served by it, as soon as it ends, rather than each by
// its own capture, in a row spaced `SHOT_SPACING_MS` apart, by which time the tester may have moved on.
const retaking = new Map<number, { readonly spots: Spot[]; readonly retaken: Promise<Retaken> }>();

/** Ends the joining of the capture awaited in the tab, and gives the elements of every step that joined it. */
function joinedAt(tabId: number): readonly Spot[] {
  const spots = retaking.get(tabId)?.spots ?? [];
  retaking.delete(tabId);
  return spots;
}

/**
 * `take`n once no frame of the tab is in a view transition, by the first step whose capture saw one; another step
 * whose capture saw it while it is awaited is served by the same capture, which asks where each step's element is
 * (`spots`): two steps sharing one image each frame their own element on it.
 * A transition still running after `TRANSITION_WAIT_MS` throws: the image would show what no measure covers.
 */
function pastTransition(tabId: number, spots: readonly Spot[], take: Take): Promise<Retaken> {
  const awaited = retaking.get(tabId);
  if (awaited !== undefined) {
    awaited.spots.push(...spots);
    return awaited.retaken;
  }
  const retaken = (async (): Promise<Retaken> => {
    const until = Date.now() + TRANSITION_WAIT_MS;
    let running = true;
    let joined: readonly Spot[] = [];
    try {
      while (running && Date.now() < until) {
        await sleep(TRANSITION_POLL_MS);
        running = await transitionRunning(tabId);
      }
    } finally {
      // A capture that sees a transition from now on waits on its own: it may be another one.
      joined = joinedAt(tabId);
    }
    if (running) {
      throw new Error(IN_TRANSITION);
    }
    const taken = await take(joined);
    return { taken, address: await addressOf(tabId) };
  })();
  retaking.set(tabId, { spots: [...spots], retaken });
  awaitedLater(retaken);
  return retaken;
}

/**
 * Whether a capture shows what its measures place: none saw a view transition, or the top frame said, as the capture
 * started, that none ran. A transition that starts while the capture is taken (the click that leaves a typed field
 * sends the form) keeps on screen the old view of the document that first measure read.
 */
function placed(moments: readonly Measured[]): boolean {
  const [asStarted] = moments;
  return (
    !inTransition(moments) ||
    (asStarted !== undefined && asStarted.top !== null && !inTransition([asStarted]))
  );
}

/**
 * `take`n for the step of `spots`, and again as soon as no frame of the tab is in a view transition, when the first
 * capture started during one: the screen then shows the document its measures read (`pastTransition`). A page that
 * moved on before the second capture (another transition running, another address) throws: the image would show a page
 * later than the step's.
 */
async function pastTransitions(tabId: number, spots: readonly Spot[], take: Take): Promise<Taken> {
  const taken = await take(spots);
  if (placed(await taken.measured.catch(() => []))) {
    return taken;
  }
  // Read as the transition is seen, once the navigation it draws has its address: a later one must not pass for it.
  const address = addressOf(tabId);
  const { taken: retaken, address: moved } = await pastTransition(tabId, spots, take);
  if (inTransition(await retaken.measured.catch(() => [])) || moved !== (await address)) {
    throw new Error(MOVED_ON);
  }
  return retaken;
}

/** The recorded tab is not the one its window shows: no attempt at its turn can capture it. */
class NotShown extends Error {
  constructor() {
    super("the recorded tab was not the visible one");
  }
}
const SWITCHED =
  "another tab was shown while the screenshot was taken, which may show it instead of the recorded tab: it was not kept";

/** The tab, when it is the one its window shows; else it throws `NotShown`. */
async function shownTab(tabId: number): Promise<chrome.tabs.Tab> {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active) {
    throw new NotShown();
  }
  return tab;
}

/**
 * The recorded tab as its window shows it, as a PNG. `captureVisibleTab` takes whichever tab is active in a window as
 * the browser takes the shot, not the tab it is meant for: the tab must be the active one of its window right before,
 * and still be once the image is back, in the same window, never brought up again since (`lastAccessed`, the moment it
 * last became active in its window, unchanged: the tester went to another tab and came back while it was taken). The
 * browser must also have told of no tab activated in that window meanwhile, which sees a tab brought up and back
 * within one tick of the clock `lastAccessed` is read from.
 */
async function pngOfShownTab(tabId: number): Promise<string> {
  // An activation told before the tab is read is not counted: the read that follows gives the state after it.
  let windowId: number | null = null;
  let switched = false;
  const activated = (info: chrome.tabs.OnActivatedInfo): void => {
    switched ||= info.windowId === windowId;
  };
  chrome.tabs.onActivated.addListener(activated);
  try {
    const before = await shownTab(tabId);
    ({ windowId } = before);
    const png = await chrome.tabs.captureVisibleTab(before.windowId, { format: "png" });
    const after = await chrome.tabs.get(tabId);
    if (
      switched ||
      !after.active ||
      after.windowId !== before.windowId ||
      after.lastAccessed !== before.lastAccessed
    ) {
      throw new Error(SWITCHED);
    }
    return png;
  } finally {
    chrome.tabs.onActivated.removeListener(activated);
  }
}

/**
 * Where the element of each of `spots` is, asked of its frame now, placed with the fields measured at the same moment
 * (`during`).
 */
function highlightsOf(
  tabId: number,
  spots: readonly Spot[],
  during: Promise<Measured>,
): ReadonlyMap<Spot, Promise<Highlight | null>> {
  return new Map(
    spots.map((spot) => {
      const highlight = Promise.all([askWhereIs(tabId, spot), during.catch(() => null)]).then(
        ([found, moment]) => highlightOf(found, spot.sent, moment),
      );
      awaitedLater(highlight);
      return [spot, highlight] as const;
    }),
  );
}

/**
 * A capture during a repaint can fail with "image readback failed", one during which the page was replaced may show the
 * widget (`widgetOff`), and one during which another tab was brought up may show it (`pngOfShownTab`): each is tried
 * once more. One whose turn comes while another tab shows is not: the step says so at once. The frames are asked where
 * their fields are as the capture starts, without delaying it, and again once it is taken. A capture during a view
 * transition is taken again as soon as it ends, once for every step that saw it (`pastTransitions`). Whether the tab
 * is the visible one is read when the capture's turn has come, not when the step arrived, since the tester may have
 * gone to another tab while it waited.
 */
export function capture(
  tabId: number,
  sent: readonly FieldsReport[] = [],
  spot: Spot | null = null,
): Promise<Capture> {
  const asked = Date.now();
  const once = async (spots: readonly Spot[]): Promise<Taken> => {
    await slot(asked);
    // Not a guard of the image (`pngOfShownTab` reads the tab again): a hidden page draws nothing, and would never say
    // the widget is off.
    await shownTab(tabId);
    // The widget in the page is taken off before anything is measured or captured (`src/widget/out-of-shot.ts`).
    const widgetBack = await widgetOff(tabId);
    const during = measure(tabId);
    awaitedLater(during);
    // Asked with the fields, as the capture starts: each element is placed where the image shows it.
    const highlights = highlightsOf(tabId, spots, during);
    let png: string;
    try {
      png = await pngOfShownTab(tabId);
    } finally {
      await widgetBack();
    }
    const after = measure(tabId);
    awaitedLater(after);
    const measured = Promise.all([during, after]);
    awaitedLater(measured);
    return { png, measured, highlights };
  };
  const take: Take = (spots) =>
    once(spots).catch((error: unknown) =>
      error instanceof NotShown ? Promise.reject(error) : once(spots),
    );
  return pastTransitions(tabId, spot === null ? [] : [spot], take).then(
    ({ png, measured, highlights }) => ({
      png,
      measured,
      // The fields sent with the step and its element are this step's own, on a capture it may share. Its spot is
      // always among those the capture asked: it took it, or joined it (`pastTransition`).
      sent,
      highlight: (spot === null ? undefined : highlights.get(spot)) ?? Promise.resolve(null),
    }),
  );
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
 * covered, or says why there is none, with where the step's element is on it. The capture itself is always a PNG
 * taken before any settings read; a JPEG and the covers are drawn on it afterwards.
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
    return { shot, shotError: null, highlight: await taken.highlight.catch(() => null) };
  } catch (error) {
    const shotError = error instanceof Error ? error.message : String(error);
    return { shot: null, shotError, highlight: null };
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
  sent: readonly FieldsReport[] = [],
  spot: Spot | null = null,
): Promise<Capture> {
  const capturing =
    kind === "fill"
      ? capture(tabId, sent, spot)
      : sleep(SHOT_DELAY_MS).then(() => capture(tabId, [], spot));
  // Awaited by `stored`, later: a step waits its turn behind the ones before it.
  awaitedLater(capturing);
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
  const spot =
    message.mark === undefined || sender.frameId === undefined
      ? null
      : { mark: message.mark, frameId: sender.frameId, sent: message.located ?? null };
  return captureFor(message.step.kind, tab.id, sent, spot);
}
