import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import type { FieldsReport, Located, PageMessage, RequestOf } from "../messages.ts";
import { widgetShownIn } from "../widget/out-of-shot.ts";
import type { Capture } from "./shots.ts";

// The capture taken again once a view transition ends, shared by every step whose capture saw it (`pastTransition`
// in `shots.ts`), driven against a fake tab: the page says it is in a transition until the test ends it, and each
// capture is numbered in the order it was taken. Time is Bun's fake clock, moved by the test: what is checked is an
// order, and no machine is slow or fast enough to change it.

const TAB_ID = 7;
const tab = { id: TAB_ID, windowId: 1, active: true };
// Another tab of the recorded tab's window, and a tab of another window.
const OTHER_TAB = 8;
const OTHER_WINDOW = { tabId: 9, windowId: 2 };
const viewport = { width: 1000, height: 800 };
// The field a typed field's step sends, measured as it was left, before the page changed.
const typedField = { left: 10, top: 40, width: 200, height: 24, secret: false };
const sentFields: FieldsReport = { viewport, fields: [typedField], frames: [] };

interface Page {
  /** Whether the page says a view transition runs in it. */
  transition: boolean;
  /** Whether a transition starts as the first capture is taken, and runs until the test ends it. */
  startsWithCapture?: boolean;
  /** Whether the transition running as the first capture starts ends as it is taken. */
  endsWithCapture?: boolean;
  /** Whether the page leaves unanswered the question of where its fields are, asked as the first capture starts. */
  silentFirst?: boolean;
  /** Each capture taken, by the fake time it was taken at. */
  readonly taken: number[];
  /** The tab's address. */
  url: string;
  /** Where the step's element is, as its recorder answers; by the frame asked, when given. */
  located?: Located;
  locatedIn?: Readonly<Record<number, Located>>;
  /** The fields the page shows before the first capture is taken, and from then on, when not none. */
  shows?: { readonly before: FieldsReport["fields"]; readonly after: FieldsReport["fields"] };
  /** Each frame asked where a step's element is, with the element's mark. */
  readonly asked?: Array<{ readonly frameId: number | undefined; readonly mark: string }>;
  /** The window the recorded tab is in, whether it is the active tab there, and when it last became so. */
  windowId: number;
  active: boolean;
  lastAccessed: number;
  /** The window each capture was taken of, in order. */
  readonly windows: number[];
  /** What the tester does while the browser takes the capture numbered as given, from 1. */
  duringShot?: (taken: number) => void;
}

type Activated = (info: { tabId: number; windowId: number }) => void;
const heard = new Set<Activated>();

/**
 * The tester brings `tabId` to the front of its window. The browser tells the extension, unless `told` is false: no
 * document orders its events with the answers to its calls, and they may come once a capture's are read. The recorded
 * tab brought up again gets a new `lastAccessed`, unless `stamped` is false: a timestamp that has not moved within one
 * tick of its clock.
 */
function activate(
  { tabId, windowId }: { tabId: number; windowId: number },
  { told = true, stamped = true } = {},
): void {
  if (windowId === page.windowId) {
    page.active = tabId === TAB_ID;
    if (page.active && stamped) {
      page.lastAccessed = Date.now() + 0.5;
    }
  }
  for (const listener of told ? heard : []) {
    listener({ tabId, windowId });
  }
}

const NEXT_URL = "https://example.test/next";
const fresh = (): Page => ({
  transition: false,
  taken: [],
  url: NEXT_URL,
  asked: [],
  windowId: 1,
  active: true,
  lastAccessed: 1,
  windows: [],
});
let page: Page = fresh();

// What the service worker stored, by key.
const saved: Record<string, unknown> = {};

// What the service worker reaches of the browser here: a page whose new document holds no field (it is past the
// change) and answers whether it is in a transition, a tab at the address the test gives it.
const fakeChrome = {
  tabs: {
    sendMessage: (
      _tabId: number,
      message: PageMessage,
      options?: { frameId?: number },
    ): Promise<unknown> => {
      if (message.type === "whereIs") {
        page.asked?.push({ frameId: options?.frameId, mark: message.mark });
        return Promise.resolve(page.locatedIn?.[options?.frameId ?? 0] ?? page.located);
      }
      if (message.type === "capturing") {
        // The widget's top frame answers by its document: another one once the first capture is taken.
        return Promise.resolve(page.taken.length === 0 ? "old page" : "new page");
      }
      if (message.type === "transition") {
        // No frame answers when none is in one.
        return Promise.resolve(page.transition ? true : undefined);
      }
      if (page.silentFirst === true && page.taken.length === 0) {
        // A page that answers nothing: its reply reads as no report.
        return Promise.resolve(null);
      }
      const shown = page.taken.length === 0 ? page.shows?.before : page.shows?.after;
      const report: FieldsReport = {
        viewport,
        fields: shown ?? [],
        frames: [],
        transition: page.transition,
      };
      return Promise.resolve(report);
    },
    captureVisibleTab: (windowId: number): Promise<string> => {
      page.taken.push(Date.now());
      page.windows.push(windowId);
      page.duringShot?.(page.taken.length);
      if (page.taken.length === 1) {
        page.transition =
          page.startsWithCapture === true || (page.transition && page.endsWithCapture !== true);
      }
      return Promise.resolve(`capture ${String(page.taken.length)}`);
    },
    get: () =>
      Promise.resolve({
        ...tab,
        windowId: page.windowId,
        active: page.active,
        lastAccessed: page.lastAccessed,
        url: page.url,
      }),
    onActivated: {
      addListener: (listener: Activated) => heard.add(listener),
      removeListener: (listener: Activated) => heard.delete(listener),
    },
  },
  storage: {
    local: {
      get: (): Promise<Record<string, unknown>> => Promise.resolve({}),
      set: (items: Record<string, unknown>): Promise<void> => {
        Object.assign(saved, items);
        return Promise.resolve();
      },
    },
    onChanged: { addListener: () => {} },
  },
};

let instances = 0;
type ShotsModule = typeof import("./shots.ts");

/** A fresh `shots.ts`, with its own queue of captures and no capture awaited after a transition. */
async function freshShots(): Promise<ShotsModule> {
  instances += 1;
  return (await import(`./shots.ts?case=${String(instances)}`)) as ShotsModule;
}

/** Moves the fake clock `ms` on, letting every promise a timer settles run before the next step. */
async function advance(ms: number): Promise<void> {
  for (let passed = 0; passed < ms; passed += 10) {
    jest.advanceTimersByTime(10);
    for (let flush = 0; flush < 5; flush += 1) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    }
  }
}

/** Where `capture`, once settled, says its step's image must be covered. */
async function coverRects(
  shots: ShotsModule,
  capture: Promise<Capture>,
): Promise<readonly unknown[]> {
  return (await shots.coversFor(await capture, true))?.rects ?? [];
}

// Each redraw of a capture `stored` starts, as it decodes the capture: Bun has no canvas, so the redraw is counted
// there and goes no further.
const REDRAW_REFUSED = "no canvas here";
let redraws = 0;
const countRedraw = (): Promise<never> => {
  redraws += 1;
  return Promise.reject(new Error(REDRAW_REFUSED));
};

beforeEach(() => {
  page = fresh();
  for (const key of Object.keys(saved)) {
    Reflect.deleteProperty(saved, key);
  }
  heard.clear();
  redraws = 0;
  Object.assign(globalThis, { chrome: fakeChrome, createImageBitmap: countRedraw });
  widgetShownIn(null);
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("the capture taken again after a view transition", () => {
  test("serves a step that joins it with its own typed field's cover, and the step that started it with none", async () => {
    const shots = await freshShots();
    page.transition = true;
    // A click's capture sees the transition first, and starts the capture taken again once it ends.
    const click = shots.capture(TAB_ID);
    await advance(50);
    // The typed field's step comes while it runs: its capture, at its turn, sees the transition and joins.
    const fill = shots.capture(TAB_ID, [sentFields]);
    await advance(700);
    expect(page.taken).toHaveLength(2);
    page.transition = false;
    await advance(2000);
    const [clicked, filled] = await Promise.all([click, fill]);
    // One capture, taken as the transition ended, serves both steps.
    expect(page.taken).toHaveLength(3);
    expect(filled.png).toBe("capture 3");
    expect(clicked.png).toBe("capture 3");
    expect(await coverRects(shots, fill)).toEqual([{ left: 10, top: 40, width: 200, height: 24 }]);
    expect(await coverRects(shots, click)).toEqual([]);
  });

  test("serves the step that started it with its typed field's cover, and a click that joins it with none", async () => {
    const shots = await freshShots();
    page.transition = true;
    const fill = shots.capture(TAB_ID, [sentFields]);
    await advance(50);
    const click = shots.capture(TAB_ID);
    await advance(700);
    expect(page.taken).toHaveLength(2);
    page.transition = false;
    await advance(2000);
    const [filled, clicked] = await Promise.all([fill, click]);
    expect(filled.png).toBe("capture 3");
    expect(clicked.png).toBe("capture 3");
    expect(await coverRects(shots, fill)).toEqual([{ left: 10, top: 40, width: 200, height: 24 }]);
    expect(await coverRects(shots, click)).toEqual([]);
  });

  test("goes before the captures asked for after its step, which already wait their turn", async () => {
    const shots = await freshShots();
    page.transition = true;
    // The typed field's capture is taken at once, and sees the transition.
    const fill = shots.capture(TAB_ID, [sentFields]);
    await advance(100);
    expect(page.taken).toHaveLength(1);
    // A later step's capture comes to wait for the next moment a capture may be taken.
    page.transition = false;
    const later = shots.capture(TAB_ID);
    // The transition has ended: the fill's capture is taken again, asked for at its step's time, before the later one.
    await advance(2000);
    const [filled, next] = await Promise.all([fill, later]);
    expect(page.taken).toHaveLength(3);
    expect(filled.png).toBe("capture 2");
    expect(next.png).toBe("capture 3");
    expect(await coverRects(shots, fill)).toEqual([{ left: 10, top: 40, width: 200, height: 24 }]);
  });

  test("is taken anew for a later transition, not given again", async () => {
    const shots = await freshShots();
    page.transition = true;
    const fill = shots.capture(TAB_ID, [sentFields]);
    await advance(100);
    page.transition = false;
    expect((await Promise.all([fill, advance(2000)]))[0].png).toBe("capture 2");
    // Another transition: a click's capture sees it, and waits for its own end.
    page.transition = true;
    const click = shots.capture(TAB_ID);
    await advance(1000);
    page.transition = false;
    await advance(2000);
    expect(page.taken).toHaveLength(4);
    expect((await click).png).toBe("capture 4");
  });

  test("is not taken for a capture that started before the transition, whose first measure places it", async () => {
    const shots = await freshShots();
    // The typed field is left by the click that sends the form: the next document starts its transition, which keeps
    // the old view on screen, while the field's capture is taken. Taken again, its image would show the next page.
    page.startsWithCapture = true;
    const fill = shots.capture(TAB_ID, [sentFields]);
    await advance(1000);
    page.transition = false;
    await advance(2000);
    expect(page.taken).toHaveLength(1);
    expect((await fill).png).toBe("capture 1");
    expect(await coverRects(shots, fill)).toEqual([{ left: 10, top: 40, width: 200, height: 24 }]);
  });

  test("is taken for a capture that started in a transition, though it ended as the capture was taken", async () => {
    const shots = await freshShots();
    // The image may show the old view, which the measure taken once it returned, of the document after, does not place.
    page.transition = true;
    page.endsWithCapture = true;
    const fill = shots.capture(TAB_ID, [sentFields]);
    await advance(2000);
    expect(page.taken).toHaveLength(2);
    expect((await fill).png).toBe("capture 2");
  });

  test("is taken for a capture whose first measure the page did not answer", async () => {
    const shots = await freshShots();
    page.startsWithCapture = true;
    page.silentFirst = true;
    const fill = shots.capture(TAB_ID, [sentFields]);
    await advance(1000);
    page.transition = false;
    await advance(2000);
    expect(page.taken).toHaveLength(2);
    expect((await fill).png).toBe("capture 2");
  });

  test("is not kept when the page went to another address before it was taken", async () => {
    const shots = await freshShots();
    page.transition = true;
    const fill = shots.capture(TAB_ID, [sentFields]);
    fill.catch(() => {});
    await advance(100);
    // The page moves on as the transition ends: the capture taken then would show a later page than the step's.
    page.url = "https://example.test/later";
    page.transition = false;
    await advance(2000);
    expect(page.taken).toHaveLength(2);
    await expect(fill).rejects.toThrow("moved on");
  });
});

/** A typed field's step, with the top frame's fields it sends. */
const typed = (extra: Partial<RequestOf<"step">> = {}): RequestOf<"step"> =>
  ({ type: "step", step: { kind: "fill" }, fields: sentFields, ...extra }) as RequestOf<"step">;
/** A sender: the recorded tab's frame `frameId`. */
const from = (frameId: number): chrome.runtime.MessageSender => ({
  tab: tab as chrome.tabs.Tab,
  frameId,
});

describe("the capture of a step as it reaches the service worker", () => {
  test("covers the fields a typed field's step sent from the top frame, not those a frame sent", async () => {
    const shots = await freshShots();
    const fromTop = shots.captureOfStep(typed(), from(0));
    await advance(100);
    const fromFrame = shots.captureOfStep(typed(), from(3));
    await advance(1000);
    expect(fromTop).not.toBeNull();
    expect(await coverRects(shots, fromTop as Promise<Capture>)).toEqual([
      { left: 10, top: 40, width: 200, height: 24 },
    ]);
    expect(await coverRects(shots, fromFrame as Promise<Capture>)).toEqual([]);
  });

  test("covers the fields the page showed as the capture started and those it shows once taken", async () => {
    const shots = await freshShots();
    // The page changes while the capture is taken: the image may show either.
    page.shows = {
      before: [{ left: 0, top: 100, width: 50, height: 10, secret: false }],
      after: [{ left: 0, top: 300, width: 50, height: 10, secret: false }],
    };
    const click = shots.captureOfStep(
      { type: "step", step: { kind: "click" } } as RequestOf<"step">,
      from(0),
    );
    await advance(2000);
    const rects = await coverRects(shots, click as Promise<Capture>);
    expect(rects).toContainEqual({ left: 0, top: 100, width: 50, height: 10 });
    expect(rects).toContainEqual({ left: 0, top: 300, width: 50, height: 10 });
  });

  test("takes no capture of a step that comes from no tab", async () => {
    const shots = await freshShots();
    expect(shots.captureOfStep(typed(), { frameId: 0 })).toBeNull();
  });

  test("asks the frame the step came from where its element is, and frames it there", async () => {
    const shots = await freshShots();
    page.located = {
      seen: "visible",
      box: { left: 5, top: 6, width: 70, height: 20 },
      point: { x: 9, y: 9 },
      viewport,
      placed: true,
    };
    const marked = shots.captureOfStep(typed({ mark: "m1" }), from(2));
    await advance(1000);
    expect(page.asked).toEqual([{ frameId: 2, mark: "m1" }]);
    expect(await (await (marked as Promise<Capture>)).highlight).toEqual({
      seen: "visible",
      box: { left: 5, top: 6, width: 70, height: 20 },
      point: { x: 9, y: 9 },
      viewport,
    });
    const unmarked = shots.captureOfStep(typed(), from(0));
    await advance(1000);
    expect(await (await (unmarked as Promise<Capture>)).highlight).toBeNull();
    expect(page.asked).toHaveLength(1);
  });
});

// A PNG the canvas encodes again shows the same pixels as the capture, and weighs a third to four fifths more: each
// step it is not needed for would make the stored recording and its export heavier, and the step slower to store.
describe("the image a step stores", () => {
  test("is the PNG as taken when covers were sought and none is drawn, the mask off", async () => {
    const shots = await freshShots();
    // The typed field is not a password: without the mask, nothing of it is covered.
    const capture = shots.captureOfStep(typed(), from(0));
    await advance(100);
    const shot = await shots.stored(capture as Promise<Capture>, false);
    expect(shot.shotError).toBeNull();
    expect(shot.shot === null ? null : saved[shot.shot]).toBe("capture 1");
    expect(redraws).toBe(0);
  });

  test("is the PNG as taken when the page shows no value to cover, the mask on", async () => {
    const shots = await freshShots();
    const click = shots.captureOfStep(
      { type: "step", step: { kind: "click" } } as RequestOf<"step">,
      from(0),
    );
    await advance(1000);
    expect(await coverRects(shots, click as Promise<Capture>)).toEqual([]);
    const shot = await shots.stored(click as Promise<Capture>, true);
    expect(shot.shotError).toBeNull();
    expect(shot.shot === null ? null : saved[shot.shot]).toBe("capture 1");
    expect(redraws).toBe(0);
  });

  test("is the PNG redrawn, once, when a value is to be covered", async () => {
    const shots = await freshShots();
    const capture = shots.captureOfStep(typed(), from(0));
    await advance(100);
    const shot = await shots.stored(capture as Promise<Capture>, true);
    expect(redraws).toBe(1);
    expect(shot.shotError).toBe(REDRAW_REFUSED);
  });
});

describe("the capture of a tab the widget shows in", () => {
  test("is taken again when another document came during it: the new one may have been drawn with its widget", async () => {
    const shots = await freshShots();
    widgetShownIn(TAB_ID);
    const click = shots.capture(TAB_ID);
    await advance(2000);
    expect(page.taken).toHaveLength(2);
    expect((await click).png).toBe("capture 2");
  });
});

// `chrome.tabs.captureVisibleTab` takes the tab active in the window as the browser takes the shot: a capture waits its
// turn, and the tester may go to another tab meanwhile, or while it is taken.
describe("the capture of the recorded tab while the tester goes to another", () => {
  test("is not taken once another tab shows when its turn comes, though the recorded one showed as its step came", async () => {
    const shots = await freshShots();
    const first = shots.capture(TAB_ID);
    const later = [shots.capture(TAB_ID), shots.capture(TAB_ID)].map((capture) =>
      shots.stored(capture, false),
    );
    await advance(100);
    expect(page.taken).toHaveLength(1);
    activate({ tabId: OTHER_TAB, windowId: 1 });
    await advance(3000);
    expect(page.taken).toHaveLength(1);
    expect((await first).png).toBe("capture 1");
    for (const shot of await Promise.all(later)) {
      expect(shot.shot).toBeNull();
      expect(shot.shotError).toBe("the recorded tab was not the visible one");
    }
    expect(Object.keys(saved)).toHaveLength(0);
  });

  test("is taken again when another tab was brought up and back while it was taken", async () => {
    const shots = await freshShots();
    page.duringShot = (taken) => {
      if (taken === 1) {
        activate({ tabId: OTHER_TAB, windowId: 1 });
        activate({ tabId: TAB_ID, windowId: 1 });
      }
    };
    const click = shots.capture(TAB_ID);
    await advance(2000);
    expect(page.taken).toHaveLength(2);
    expect((await click).png).toBe("capture 2");
  });

  test("is not kept when the other tab stays, though the browser tells of it only later", async () => {
    const shots = await freshShots();
    page.duringShot = () => {
      activate({ tabId: OTHER_TAB, windowId: 1 }, { told: false });
    };
    const click = shots.capture(TAB_ID);
    click.catch(() => {});
    await advance(2000);
    expect(page.taken).toHaveLength(1);
    await expect(click).rejects.toThrow("not the visible one");
  });

  test("is taken again when another tab was brought up and back, though the browser tells of it only later", async () => {
    const shots = await freshShots();
    page.duringShot = (taken) => {
      if (taken === 1) {
        activate({ tabId: OTHER_TAB, windowId: 1 }, { told: false });
        activate({ tabId: TAB_ID, windowId: 1 }, { told: false });
      }
    };
    const click = shots.capture(TAB_ID);
    await advance(2000);
    expect(page.taken).toHaveLength(2);
    expect((await click).png).toBe("capture 2");
  });

  test("is taken again when another tab was brought up and back within one tick of the clock", async () => {
    const shots = await freshShots();
    page.duringShot = (taken) => {
      if (taken === 1) {
        activate({ tabId: OTHER_TAB, windowId: 1 });
        activate({ tabId: TAB_ID, windowId: 1 }, { stamped: false });
      }
    };
    const click = shots.capture(TAB_ID);
    await advance(2000);
    expect(page.taken).toHaveLength(2);
    expect((await click).png).toBe("capture 2");
  });

  test("ends at once, not tried again, when another tab shows at its turn", async () => {
    const shots = await freshShots();
    activate({ tabId: OTHER_TAB, windowId: 1 });
    let said: unknown = null;
    shots.capture(TAB_ID).catch((error: unknown) => {
      said = error;
    });
    await advance(100);
    expect(String(said)).toContain("not the visible one");
    // The tester comes back: no capture of a later moment is taken for that step.
    activate({ tabId: TAB_ID, windowId: 1 });
    await advance(2000);
    expect(page.taken).toHaveLength(0);
  });

  test("keeps no image when the other tab stays, and the step says why", async () => {
    const shots = await freshShots();
    page.duringShot = () => {
      activate({ tabId: OTHER_TAB, windowId: 1 });
    };
    const click = shots.capture(TAB_ID);
    const shot = shots.stored(click, false);
    await advance(2000);
    // Tried once more, the recorded tab no longer shows: no second capture is taken.
    expect(page.taken).toHaveLength(1);
    expect(await shot).toEqual({
      shot: null,
      shotError: "the recorded tab was not the visible one",
      highlight: null,
    });
    expect(Object.keys(saved)).toHaveLength(0);
  });

  test("is kept when a tab of another window is brought up while it is taken", async () => {
    const shots = await freshShots();
    page.duringShot = () => {
      activate(OTHER_WINDOW);
    };
    const click = shots.capture(TAB_ID);
    await advance(2000);
    expect(page.taken).toHaveLength(1);
    expect((await click).png).toBe("capture 1");
  });

  test("is taken again, of its new window, when the tab was moved to another window while it was taken", async () => {
    const shots = await freshShots();
    // The tab dragged to the other window is its active tab there: the browser tells of no activation in its first one
    // when that one had no other tab.
    page.duringShot = (taken) => {
      if (taken === 1) {
        page.windowId = OTHER_WINDOW.windowId;
      }
    };
    const click = shots.capture(TAB_ID);
    await advance(2000);
    expect(page.windows).toEqual([1, OTHER_WINDOW.windowId]);
    expect((await click).png).toBe("capture 2");
  });

  test("is not taken again after a view transition once another tab shows", async () => {
    const shots = await freshShots();
    page.transition = true;
    const fill = shots.capture(TAB_ID, [sentFields]);
    fill.catch(() => {});
    await advance(100);
    activate({ tabId: OTHER_TAB, windowId: 1 });
    page.transition = false;
    await advance(3000);
    expect(page.taken).toHaveLength(1);
    await expect(fill).rejects.toThrow("not the visible one");
  });

  test("asks a hidden page nothing, though the widget shows there", async () => {
    const shots = await freshShots();
    widgetShownIn(TAB_ID);
    const asked: string[] = [];
    const send = fakeChrome.tabs.sendMessage;
    fakeChrome.tabs.sendMessage = (tabId, message, options) => {
      asked.push(message.type);
      return send(tabId, message, options);
    };
    activate({ tabId: OTHER_TAB, windowId: 1 });
    const click = shots.capture(TAB_ID);
    click.catch(() => {});
    await advance(100);
    fakeChrome.tabs.sendMessage = send;
    await expect(click).rejects.toThrow("not the visible one");
    expect(asked).toEqual([]);
  });

  test("leaves no listener behind", async () => {
    const shots = await freshShots();
    page.duringShot = () => {
      activate({ tabId: OTHER_TAB, windowId: 1 });
    };
    const click = shots.capture(TAB_ID);
    click.catch(() => {});
    await advance(2000);
    await Promise.all([shots.capture(TAB_ID).catch(() => null), advance(2000)]);
    expect(heard.size).toBe(0);
  });
});

/** An element of `width` × 20 at `left`, seen where the step's frame says. */
const placedAt = (left: number): Located => ({
  seen: "visible",
  box: { left, top: 6, width: 70, height: 20 },
  point: { x: left + 5, y: 9 },
  viewport,
  placed: true,
});
const leftOf = async (capture: Promise<Capture> | null): Promise<number | null> =>
  (await (await (capture as Promise<Capture>)).highlight)?.box?.left ?? null;

// The capture taken again once a view transition ends serves every step that saw it: each step's element is framed
// where it is on that capture, not where the element of the step that started it is.
describe("the frame of each step a capture taken again after a view transition serves", () => {
  test("is each step's own, as on captures of their own", async () => {
    const shots = await freshShots();
    page.locatedIn = { 0: placedAt(10), 2: placedAt(300) };
    const first = shots.captureOfStep(typed({ mark: "a" }), from(0));
    await advance(100);
    const second = shots.captureOfStep(typed({ mark: "b" }), from(2));
    await advance(1000);
    expect(page.taken).toHaveLength(2);
    expect([await leftOf(first), await leftOf(second)]).toEqual([10, 300]);
  });

  test("is each step's own on the one capture they share", async () => {
    const shots = await freshShots();
    page.locatedIn = { 0: placedAt(10), 2: placedAt(300) };
    page.transition = true;
    const first = shots.captureOfStep(typed({ mark: "a" }), from(0));
    await advance(100);
    const second = shots.captureOfStep(typed({ mark: "b" }), from(2));
    await advance(700);
    expect(page.taken).toHaveLength(2);
    page.transition = false;
    await advance(2000);
    expect(page.taken).toHaveLength(3);
    expect((await (first as Promise<Capture>)).png).toBe("capture 3");
    expect((await (second as Promise<Capture>)).png).toBe("capture 3");
    expect([await leftOf(first), await leftOf(second)]).toEqual([10, 300]);
    // Each element is asked where it is on the capture taken again.
    expect(page.asked?.filter(({ mark }) => mark === "b")).toHaveLength(2);
  });

  test("frames a step that joins a capture started by a step with no element", async () => {
    const shots = await freshShots();
    page.locatedIn = { 2: placedAt(300) };
    page.transition = true;
    // A navigation starts the capture taken again; a marked step joins it.
    const navigation = shots.capture(TAB_ID);
    await advance(100);
    const marked = shots.captureOfStep(typed({ mark: "b" }), from(2));
    await advance(700);
    page.transition = false;
    await advance(2000);
    expect(page.taken).toHaveLength(3);
    expect(await (await navigation).highlight).toBeNull();
    expect(await leftOf(marked)).toBe(300);
  });
});
