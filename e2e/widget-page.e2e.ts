// A page that works against the widget, or is only slow: the widget is back at once after each capture; a page busy
// for half a second on every frame still gets its screenshots; one too busy to draw in time gets none rather than one
// that shows the widget; a drag the page started and the tester released over the widget ends for the page; a page
// that takes the widget off as soon as it comes back keeps answering, and the widget comes back once it stops, with
// its tries to go back again. On the kit's form, in Playwright's Chromium with the unpacked extension. Usage: bun
// e2e/widget-page.e2e.ts (after bun run build).
import { checks, recordingOf, until } from "./checks.ts";
import { launch, popupDriver, startApp } from "./kit.ts";
import { partOf, storeOf, widgetShown } from "./widget-kit.ts";

/** What the page keeps of its own doings, on `globalThis.page`. */
interface PageState {
  /** When the widget was shown or hidden, by the page's clock. */
  shown: [number, boolean][];
  /** How long each of the page's frames keeps it busy. */
  busy: number;
  /** What the page heard of a drag it started. */
  drag: string[];
  dragging: boolean;
  removed: number;
  remover: MutationObserver | null;
}
type Global = typeof globalThis & { page: PageState };

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { check, finish } = checks();
const { session, stepCount } = recordingOf(worker);
const { place, chooseSurface } = storeOf(worker);

await chooseSurface("widget");
const app = await context.newPage();
const cdp = await context.newCDPSession(app);
await app.goto(`${origin}/form`);
await app.bringToFront();
await popup.open();
await popup.start("Widget contre la page");
await until("the first step", async () => (await stepCount()) >= 1);
await until("the widget", () => widgetShown(app));
await Bun.sleep(500);

await app.evaluate(() => {
  const page: PageState = {
    shown: [],
    busy: 0,
    drag: [],
    dragging: false,
    removed: 0,
    remover: null,
  };
  (globalThis as Global).page = page;
  const host = document.querySelector("stepcapture-widget");
  const log = (): void => {
    if (host !== null) {
      page.shown.push([performance.now(), getComputedStyle(host).visibility === "visible"]);
    }
  };
  log();
  if (host !== null) {
    new MutationObserver(log).observe(host, { attributes: true, attributeFilter: ["style"] });
  }
  // A slider's way: pressed on an element, followed and let go on the document.
  document.querySelector("h6")?.addEventListener("mousedown", () => {
    page.dragging = true;
  });
  for (const type of ["mousemove", "mouseup", "pointerup"]) {
    document.addEventListener(type, () => {
      if (page.dragging) {
        page.drag.push(type);
      }
      if (type === "mouseup") {
        page.dragging = false;
      }
    });
  }
});

/** A click on the page that makes a step, and the step once its capture is stored. */
async function stepByClick(
  waitMs: number,
): Promise<{ shot: string | null; shotError: string | null } | null> {
  const before = await stepCount();
  const box = await app.locator('input[name="actif"]').boundingBox();
  await app.mouse.click((box?.x ?? 0) + 4, (box?.y ?? 0) + 4);
  await until("the step", async () => (await stepCount()) > before, waitMs / 100);
  return (await session())?.steps[before] ?? null;
}

// An ordinary page: the widget goes off for the capture and is back as soon as it is taken.
const ordinary = await stepByClick(5000);
await Bun.sleep(1000);
const shown = await app.evaluate(() => (globalThis as Global).page.shown);
const hidden = shown.flatMap(([at, on], index) =>
  on ? [] : [Math.round((shown[index + 1]?.[0] ?? Infinity) - at)],
);
check(
  "after a step's capture the widget is back at once, not when it gives up waiting",
  ordinary?.shot !== null && hidden.length > 0 && hidden.every((span) => span < 1000),
  JSON.stringify({ ordinary: ordinary?.shotError, hidden }),
);

// A page busy for half a second on every frame draws twice in a second or so: its steps keep their screenshots.
await app.evaluate(() => {
  const page = (globalThis as Global).page;
  page.busy = 500;
  const spin = (): void => {
    const end = performance.now() + page.busy;
    while (performance.now() < end) {
      // The page's own work, holding the thread.
    }
    if (page.busy > 0) {
      requestAnimationFrame(spin);
    }
  };
  requestAnimationFrame(spin);
});
const slow = await stepByClick(10_000);
check(
  "a page busy half a second on every frame keeps its screenshots",
  slow !== null && slow.shot !== null,
  JSON.stringify(slow),
);
// A page whose widget is already off answers a capture only once it has been drawn: a page that has just replaced
// another, its widget not drawn yet, may not have been drawn at all, and the screen then still shows the one before.
const BUSY_MS = 300;
await app.evaluate((busy) => {
  (globalThis as Global).page.busy = busy;
}, BUSY_MS);
const tabId = (await session())?.tabId ?? -1;
const offAnswer = await worker.evaluate(async (tab) => {
  const ask = (on: boolean): Promise<unknown> =>
    chrome.tabs.sendMessage(tab, { type: "capturing", on }, { frameId: 0 });
  await ask(true);
  const asked = performance.now();
  await ask(true);
  const waited = performance.now() - asked;
  await ask(false);
  await ask(false);
  return waited;
}, tabId);
check(
  "a page whose widget is already off answers a capture once it has drawn a frame",
  offAnswer > BUSY_MS * 1.5,
  `${String(Math.round(offAnswer))} ms on a page busy ${String(BUSY_MS)} ms a frame`,
);
// Too busy to draw the page without the widget in time: no screenshot rather than one that shows it.
await app.evaluate(() => {
  (globalThis as Global).page.busy = 4000;
});
const stuck = await stepByClick(30_000);
check(
  "a page too busy to draw in time gets no screenshot, and says why",
  stuck !== null && stuck.shot === null && stuck.shotError?.includes("widget") === true,
  JSON.stringify(stuck),
);
await app.evaluate(() => {
  (globalThis as Global).page.busy = 0;
});
check(
  "the widget is back once the page draws again",
  await until("the widget", () => widgetShown(app), 100),
);

// The tester presses on the page, drags and lets go over the widget: the page hears the release.
const card = await partOf(cdp, "class", "w");
const heading = await app.locator("h6").first().boundingBox();
const placed = await place();
await app.mouse.move((heading?.x ?? 0) + 5, (heading?.y ?? 0) + 5);
await app.mouse.down();
await app.mouse.move(
  (card?.x ?? 0) + (card?.width ?? 0) / 2,
  (card?.y ?? 0) + (card?.height ?? 0) / 2,
  {
    steps: 10,
  },
);
await app.mouse.up();
await Bun.sleep(300);
const drag = await app.evaluate(() => {
  const { drag: heard, dragging } = (globalThis as Global).page;
  return { heard: [...new Set(heard)], dragging };
});
check(
  "a drag the page started, let go over the widget, ends for the page",
  !drag.dragging && drag.heard.includes("mouseup") && drag.heard.includes("pointerup"),
  JSON.stringify(drag),
);
check(
  "and moves neither the widget nor the recording",
  JSON.stringify(await place()) === JSON.stringify(placed) && (await session())?.recording === true,
);

// A page that takes off every element of its own under `<html>` as soon as it is added.
await app.evaluate(() => {
  const page = (globalThis as Global).page;
  const removeDashed = (): void => {
    for (const child of document.documentElement.querySelectorAll(":scope > *")) {
      if (child.tagName.includes("-")) {
        child.remove();
        page.removed += 1;
      }
    }
  };
  page.remover = new MutationObserver(removeDashed);
  page.remover.observe(document.documentElement, { childList: true });
  // Once this script has answered: a tab that freezes then fails the check below instead of this call.
  setTimeout(removeDashed, 0);
});
await Bun.sleep(2000);
const removed = (): Promise<number | null> =>
  Promise.race([
    app.evaluate(() => (globalThis as Global).page.removed),
    Bun.sleep(3000).then(() => null),
  ]);
const answer = await removed();
check("a page that keeps taking the widget off still answers", answer !== null);
if (answer !== null) {
  await Bun.sleep(2000);
  const later = await removed();
  check("the widget stops going back", later === answer, JSON.stringify({ answer, later }));
  await app.evaluate(() => {
    (globalThis as Global).page.remover?.disconnect();
  });
  await stepByClick(5000);
  check(
    "once the page stops, the widget comes back with the next step",
    await until("the widget", () => widgetShown(app)),
  );
  // Sent again, it has its tries again: taken off once more, it goes back by itself.
  await app.evaluate(() => {
    document.querySelector("stepcapture-widget")?.remove();
  });
  check(
    "and taken off once more, it goes back by itself",
    await until("the widget", () => widgetShown(app)),
  );
}

// A frozen tab would hold the browser's closing too: the process ends without it, and Playwright's own exit takes it.
if (answer !== null) {
  await context.close();
}
await server.stop(true);
finish();
