// Where the recording shows, as the settings choose: the toolbar icon opens the side panel by default and the popup
// otherwise; the side panel's page groups the steps by phase and shows the last screenshot; the widget appears in the
// top frame of the recorded page only, folds, unfolds, is dragged to an edge with the mouse and sent to another with
// the arrow keys, keeps its place across pages, and none of it reaches the page: no event the page listens to, no
// step, no focus taken from the field the tester is in. Its buttons point at an expected result, stop and export, and
// no exported screenshot shows it, while a screenshot of the page taken meanwhile does. On the kit's form, in
// Playwright's Chromium with the unpacked extension. Usage: bun e2e/widget.e2e.ts (after bun run build).
import type { Page } from "playwright";
import { z } from "zod";

import { DARK } from "../src/theme/palette.ts";
import { checks, recordingOf, until } from "./checks.ts";
import { answerExpected, launch, popupDriver, readExport, rgbOf, startApp } from "./kit.ts";
import { colourIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";
import { clickPart, partOf, partText, stillPartOf, storeOf, widgetShown } from "./widget-kit.ts";

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { check, finish } = checks();
const { session, stepCount } = recordingOf(worker);
const { place, chooseSurface } = storeOf(worker);
const workerErrors: string[] = [];
worker.on("console", (message) => {
  if (message.type() === "error") {
    workerErrors.push(message.text());
  }
});

const ExportedJson = z.object({
  steps: z.array(z.object({ shot: z.string().nullable(), framedShot: z.string().nullable() })),
});
/** The widget's card in the theme's dark scheme, as a screenshot shows it. */
const WIDGET_FILL = rgbOf(DARK.surface) as [number, number, number];

/** What the page itself heard, by listeners on its window and document, capturing, as a page's own would be. */
const heard = (app: Page): Promise<string[]> =>
  app.evaluate(() => (globalThis as unknown as { heard: string[] }).heard.splice(0));

// The toolbar icon: the side panel by default, the popup once the widget is chosen.
const opens = (): Promise<{ popup: string; panel: boolean }> =>
  worker.evaluate(async () => ({
    popup: await chrome.action.getPopup({}),
    panel: (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick ?? false,
  }));
await until("the toolbar icon to be set", async () => (await opens()).panel);
const byDefault = await opens();
check(
  "by default the toolbar icon opens the side panel, not the popup",
  byDefault.panel && byDefault.popup === "",
  JSON.stringify(byDefault),
);
await chooseSurface("widget");
await until("the popup to come back", async () => (await opens()).popup.endsWith("popup.html"));
const withWidget = await opens();
check(
  "with the widget chosen, the toolbar icon opens the popup",
  !withWidget.panel && withWidget.popup.endsWith("popup.html"),
  JSON.stringify(withWidget),
);

const app = await context.newPage();
const cdp = await context.newCDPSession(app);
await app.goto(`${origin}/form`);
await app.bringToFront();
await popup.open();
await popup.start("Widget");
await until("the first step", async () => (await stepCount()) >= 1);
check("the widget shows in the recorded page", await until("the widget", () => widgetShown(app)));
const frame = app.frames().find((one) => one.url().endsWith("/frame"));
check(
  "the widget shows in the top frame only, not in the page's frame",
  (await frame?.evaluate(() => document.querySelector("stepcapture-widget") === null)) === true,
);
check(
  "the page cannot read into the widget: its shadow root is closed",
  await app.evaluate(() => document.querySelector("stepcapture-widget")?.shadowRoot === null),
);

await app.evaluate(() => {
  const heardList: string[] = [];
  (globalThis as unknown as { heard: string[] }).heard = heardList;
  for (const type of ["pointerdown", "mousedown", "click", "keydown", "focusin", "focusout"]) {
    for (const target of [globalThis, document]) {
      target.addEventListener(type, () => heardList.push(type), true);
    }
  }
});

await clickPart(app, cdp, "data-act", "fold");
await until("the widget to fold", async () => (await place())?.open === false);
check(
  "the fold button folds the widget into a pill, and it is kept",
  (await place())?.open === false,
);
await clickPart(app, cdp, "data-act", "unfold");
await until("the widget to unfold", async () => (await place())?.open === true);
check("the pill unfolds it", (await place())?.open === true);
// The card fades in for a moment: the grip is read once it stands still.
await Bun.sleep(400);

const grip = await partOf(cdp, "class", "grip");
if (grip === null) {
  throw new Error("The widget shows no grip.");
}
const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
await app.mouse.move(from.x, from.y);
await app.mouse.down();
for (let move = 1; move <= 12; move += 1) {
  await app.mouse.move(from.x - (from.x - 180) * (move / 12), from.y - 200 * (move / 12));
  await Bun.sleep(16);
}
await Bun.sleep(150);
await app.mouse.up();
await until("the widget to settle on the left edge", async () => (await place())?.x === 0);
const dropped = await place();
check(
  "a drag drops the widget against the nearest edge, the left one",
  dropped?.x === 0,
  JSON.stringify(dropped),
);
const card = await partOf(cdp, "class", "w");
await Bun.sleep(600);
const settled = await partOf(cdp, "class", "w");
check(
  "it settles at the gap from the edge",
  settled !== null && Math.abs(settled.x - 12) <= 1,
  JSON.stringify({ card, settled }),
);

await cdp.send("DOM.focus", { nodeId: (await partOf(cdp, "class", "grip"))?.nodeId ?? 0 });
await app.keyboard.press("ArrowUp");
await until("the widget to go up", async () => (await place())?.y === 0);
check("an arrow key sends it against the top edge", (await place())?.y === 0);
await app.keyboard.press("ArrowDown");
await until("the widget to go down", async () => (await place())?.y === 1);
check("and another against the bottom edge", (await place())?.y === 1);
// It slides there from the top, over the field: the field is clicked once it has gone by.
await Bun.sleep(600);
// The tester types in a field, then folds, unfolds and drags the widget: the field keeps the focus, nothing is heard.
await app.locator("#q").click();
await app.keyboard.type("Dub");
await heard(app);
const before = await stepCount();
await clickPart(app, cdp, "data-act", "fold");
await clickPart(app, cdp, "data-act", "unfold");
await Bun.sleep(400);
const dragFrom = await partOf(cdp, "class", "grip");
await app.mouse.move((dragFrom?.x ?? 0) + 10, (dragFrom?.y ?? 0) + 2);
await app.mouse.down();
await app.mouse.move(400, 300, { steps: 8 });
await app.mouse.move(60, 500, { steps: 8 });
await app.mouse.up();
await Bun.sleep(300);
const pageHeard = await heard(app);
check(
  "the page hears none of the clicks and drags on the widget",
  pageHeard.length === 0,
  pageHeard.join(", "),
);
check(
  "the field the tester was in keeps the focus",
  await app.evaluate(() => document.activeElement?.id === "q"),
);

await app.locator("#mat-input-3").fill("Dupont");
await app.locator("#canton").selectOption("Valais");
await app.locator("text=Actif").click();
await app.locator('button[type="submit"]').first().click();
await app.waitForURL(/\/done/u);
await until(
  "the steps of the form, up to the next page",
  async () => (await session())?.steps.at(-1)?.url.endsWith("/done") === true,
);
const afterGestures = (await session())?.steps.slice(before) ?? [];
check(
  "no step is recorded for the widget's gestures: the next one is the field left after them",
  afterGestures[0]?.kind === "fill" &&
    afterGestures.every(
      ({ target }) => target?.description.openingTag.includes("stepcapture") !== true,
    ),
  JSON.stringify(afterGestures.map(({ kind, target }) => [kind, target?.description.name])),
);
check("the widget shows again on the next page", await until("the widget", () => widgetShown(app)));
await Bun.sleep(500);
const nextPage = await partOf(cdp, "class", "w");
check(
  "where the tester left it",
  nextPage !== null && Math.abs(nextPage.x - 12) <= 1,
  JSON.stringify(nextPage),
);

// The tester zooms the page: the widget keeps its size on the screen, so it takes fewer of the page's pixels.
const zoomTab = (await session())?.tabId ?? -1;
const unzoomed = await partOf(cdp, "class", "w");
await worker.evaluate(async (tab) => {
  await chrome.tabs.setZoom(tab, 1.5);
}, zoomTab);
await until("the widget to shrink in the page", async () => {
  const now = await partOf(cdp, "class", "w");
  return now !== null && unzoomed !== null && now.width < unzoomed.width * 0.8;
});
const zoomed = await partOf(cdp, "class", "w");
check(
  "at 150 % zoom the widget keeps its size on the screen, inside the page",
  zoomed !== null &&
    unzoomed !== null &&
    Math.abs(zoomed.width - unzoomed.width / 1.5) <= 2 &&
    zoomed.x + zoomed.width <= (await app.evaluate(() => innerWidth)),
  JSON.stringify({ unzoomed, zoomed }),
);
await worker.evaluate(async (tab) => {
  await chrome.tabs.setZoom(tab, 1);
}, zoomTab);
await until("the widget at its size", async () => {
  const now = await partOf(cdp, "class", "w");
  return now !== null && unzoomed !== null && Math.abs(now.width - unzoomed.width) <= 2;
});

await Bun.sleep(1200);
await until("the widget", () => widgetShown(app));
const pageShot = await app.screenshot();
const strip: Box = { x: 0, y: 0, width: 330, height: 800 };
const inPage = await colourIn(
  app,
  `data:image/png;base64,${pageShot.toString("base64")}`,
  strip,
  WIDGET_FILL,
);

const expecting = await stepCount();
await clickPart(app, cdp, "data-act", "pick");
check(
  "pointing an expected result takes the widget off",
  await until("the widget to go", async () => !(await widgetShown(app))),
);
// The element card's pointing takes over from it: the widget stays off, and comes back once it is cancelled.
const recordedTab = (await session())?.tabId ?? -1;
await worker.evaluate(async (tabId) => {
  await chrome.tabs.sendMessage(tabId, { type: "copy" }, { frameId: 0 });
}, recordedTab);
await Bun.sleep(300);
check("pointing at an element card after it keeps the widget off", !(await widgetShown(app)));
await app.keyboard.press("Escape");
check(
  "the widget comes back once the pointing is cancelled",
  await until("the widget", () => widgetShown(app)),
);
await clickPart(app, cdp, "data-act", "pick");
await until("the widget to go", async () => !(await widgetShown(app)));
await app.locator(".toast").click();
await answerExpected(app, "L'employé est créé");
await until("the expected result", async () => (await stepCount()) > expecting);
const expected = (await session())?.steps.find((step) => step.kind === "expect");
check(
  "the widget's button points an expected result",
  expected?.note === "L'employé est créé",
  JSON.stringify((await session())?.steps.map(({ kind }) => kind)),
);
check("the widget comes back after", await until("the widget", () => widgetShown(app)));

// A page's script finds the host by its tag and sends it clicks and keys where the buttons are: they do nothing.
const stopButton = await partOf(cdp, "data-act", "stop");
await app.evaluate(
  (at) => {
    const host = document.querySelector("stepcapture-widget");
    const x = at.x + at.width / 2;
    const y = at.y + at.height / 2;
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const made = type.startsWith("pointer")
        ? new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, composed: true })
        : new MouseEvent(type, {
            clientX: x,
            clientY: y,
            detail: 1,
            bubbles: true,
            composed: true,
          });
      host?.dispatchEvent(made);
    }
    host?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, composed: true }),
    );
  },
  stopButton ?? { x: 0, y: 0, width: 0, height: 0 },
);
const placeBefore = await place();
await clickPart(app, cdp, "data-act", "fold");
await until("the widget to fold", async () => (await place())?.open === false);
check(
  "a page's own clicks and keys on the widget neither stop the recording nor move it",
  (await session())?.recording === true && (await place())?.y === placeBefore?.y,
  JSON.stringify({ recording: (await session())?.recording, placeBefore, now: await place() }),
);
await clickPart(app, cdp, "data-act", "unfold");
await until("the widget to unfold", async () => (await place())?.open === true);
await Bun.sleep(400);
// The widget is drawn again whenever the recording changes, which a step does while the tester holds a button down.
await worker.evaluate(() => {
  const counted = globalThis as typeof globalThis & { widgetSends: number };
  counted.widgetSends = 0;
  const send = chrome.tabs.sendMessage.bind(chrome.tabs);
  chrome.tabs.sendMessage = ((...args: Parameters<typeof send>) => {
    counted.widgetSends += (args[1] as { type?: string } | undefined)?.type === "widget" ? 1 : 0;
    return send(...args);
  }) as typeof chrome.tabs.sendMessage;
});
// Held down and never let go where the page hears it (the tester let go in another tab), while views keep coming, the
// widget still shows what changed, a moment after the first of them.
const lostLine = async (): Promise<string> => (await partText(cdp, "class", "lost")) ?? "";
const tabId = (await session())?.tabId ?? -1;
const lose = (): Promise<void> =>
  worker.evaluate(
    (tab) => chrome.storage.local.set({ stepLost: { tabId: tab, reason: "held" } }),
    tabId,
  );
async function pressStatus(): Promise<void> {
  const statusAt = await stillPartOf(cdp, "class", "status");
  if (statusAt === null) {
    throw new Error("The widget shows no status.");
  }
  await app.mouse.move(statusAt.x + statusAt.width / 2, statusAt.y + statusAt.height / 2);
  await app.mouse.down();
}
async function unlose(): Promise<void> {
  await app.mouse.up();
  await worker.evaluate(() => chrome.storage.local.remove("stepLost"));
  await until("the lost step's line to go", async () => (await lostLine()) === "");
}
await pressStatus();
await lose();
let nudges = 0;
const nudging = setInterval(() => {
  nudges += 1;
  void worker.evaluate(
    (nth) => chrome.storage.local.set({ widgetDismissed: `nudge ${String(nth)}` }),
    nudges,
  );
}, 200);
await Bun.sleep(300);
const whileHeld = await lostLine();
check(
  "held down without a release while views keep coming, the widget shows what changed a moment later",
  whileHeld === "" && (await until("the lost step's line", async () => (await lostLine()) !== "")),
  `a moment after the change: ${JSON.stringify(whileHeld)}`,
);
clearInterval(nudging);
await unlose();
// Taken off the page and shown again in the middle of a press, the widget shows the view it comes back with.
await pressStatus();
await chooseSurface("popup");
await until("the widget to go", async () => !(await widgetShown(app)));
await lose();
await chooseSurface("widget");
await until("the widget back", () => widgetShown(app));
const backWith = await lostLine();
check(
  "taken off and shown again during a press, the widget shows its view at once",
  backWith !== "",
  JSON.stringify(backWith),
);
await unlose();
const stopAt = await stillPartOf(cdp, "data-act", "stop");
if (stopAt === null) {
  throw new Error("The widget shows no stop button.");
}
await app.mouse.move(stopAt.x + stopAt.width / 2, stopAt.y + stopAt.height / 2);
await worker.evaluate(() => {
  (globalThis as typeof globalThis & { widgetSends: number }).widgetSends = 0;
});
await app.mouse.down();
await worker.evaluate(() => chrome.storage.local.set({ widgetDismissed: "another recording" }));
const sentWhilePressed = await until("the widget's view sent during the press", () =>
  worker.evaluate(
    () => (globalThis as typeof globalThis & { widgetSends: number }).widgetSends > 0,
  ),
);
await Bun.sleep(300);
await app.mouse.up();
await until("the recording to stop", async () => (await session())?.recording === false);
check(
  "its stop button ends the recording, though the widget's view came while it was held down",
  sentWhilePressed && (await session())?.recording === false,
  `view sent during the press: ${String(sentWhilePressed)}`,
);
await until("the export button", async () => (await partOf(cdp, "data-act", "export")) !== null);
const downloadsBefore = await worker.evaluate(
  async () => (await chrome.downloads.search({})).length,
);
await clickPart(app, cdp, "data-act", "export");
const zipPath = await (async (): Promise<string> => {
  for (let tried = 0; tried < 100; tried += 1) {
    const [done] = await worker.evaluate(async (count) => {
      const all = await chrome.downloads.search({ orderBy: ["-startTime"] });
      return all.length > count
        ? all.filter(({ state }) => state === "complete").map(({ filename }) => filename)
        : [];
    }, downloadsBefore);
    if (done !== undefined) {
      return done;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export did not complete.");
})();
check("its export button writes the zip", zipPath.endsWith(".zip"), zipPath);

const zip = await readExport(zipPath);
// The screenshots as taken and the framed ones.
const files = [
  ...new Set(
    ExportedJson.parse(JSON.parse(zip.json)).steps.flatMap(({ shot, framedShot }) =>
      [shot, framedShot].filter((file) => file !== null),
    ),
  ),
];
const counts = await Promise.all(
  files.map((file) => {
    const bytes = zip.entries.get(file);
    return bytes === undefined
      ? -1
      : colourIn(
          app,
          `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`,
          strip,
          WIDGET_FILL,
        );
  }),
);
check(
  "the check sees the widget in a screenshot of the page taken meanwhile",
  inPage > 2000,
  String(inPage),
);
check(
  "no exported screenshot shows the widget",
  files.length >= 6 && counts.every((count) => count >= 0 && count < 50),
  `${String(files.length)} screenshots, widget pixels: ${counts.join(", ")}`,
);

// Nothing the recording keeps changes as its page reloads, and the widget comes back.
await app.reload();
check(
  "an ended recording's widget shows again as its page reloads",
  await until("the widget", () => widgetShown(app)),
);
await chooseSurface("popup");
check(
  "choosing the popup takes the widget off the page",
  await until(
    "the widget to go",
    async () => await app.evaluate(() => document.querySelector("stepcapture-widget") === null),
  ),
);
await chooseSurface("widget");
await until("the widget", () => widgetShown(app));
await clickPart(app, cdp, "data-act", "dismiss");
check(
  "its × takes it off for this recording",
  await until(
    "the widget to go",
    async () => await app.evaluate(() => document.querySelector("stepcapture-widget") === null),
  ),
);
await app.reload();
await Bun.sleep(800);
check(
  "and it stays off on the next page",
  await app.evaluate(() => document.querySelector("stepcapture-widget") === null),
);

const panel = await context.newPage();
await panel.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html?surface=panel`);
await panel.waitForSelector("#steps li.step");
const bands = await panel.locator("#steps li.phase").allTextContents();
check(
  "the side panel groups the steps under their phases",
  bands.join(" / ") === "Étant donné / Quand / Alors",
  bands.join(" / "),
);
check(
  "and shows the last screenshot",
  await panel
    .locator("#last-shot img")
    .evaluate((image) => image instanceof HTMLImageElement && image.naturalWidth > 0),
);
// A narrow panel of a laptop's height: the steps keep a third of it at least, the screenshot shrinking for them.
await panel.setViewportSize({ width: 320, height: 640 });
const listShare = await panel.evaluate(
  () => (document.querySelector("#steps")?.getBoundingClientRect().height ?? 0) / innerHeight,
);
check(
  "in a narrow side panel of a laptop's height the steps keep a third of it",
  listShare >= 1 / 3,
  listShare.toFixed(2),
);
// A narrow, short panel: the buttons stay in view, the steps alone scroll.
await panel.setViewportSize({ width: 320, height: 420 });
check(
  "in a short side panel the buttons stay in view",
  await panel.evaluate(() =>
    ["#export", "#resume", "#clear"].every((selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      return box !== undefined && box.height > 0 && box.bottom <= innerHeight;
    }),
  ),
);
// The popup closes as the settings open; the side panel stays.
await panel.click("#settings");
const settingsOpen = (): Promise<boolean> =>
  Promise.resolve(context.pages().some((page) => page.url().endsWith("/options.html")));
const settingsOpened = await until("the settings page", settingsOpen);
// The popup closes once the settings page has opened: the panel is read a moment after.
await Bun.sleep(300);
check("the side panel stays open as the settings open", settingsOpened && !panel.isClosed());
await panel.click("#clear");
await Bun.sleep(300);
check(
  "a first click on Effacer in the side panel asks again and clears nothing",
  (await session()) !== null &&
    (await panel.locator("#clear").textContent()) === "Confirmer l'effacement",
);
await panel.click("#clear");
check(
  "a second click clears the recording",
  await until("the recording to go", async () => (await session()) === null),
);
check("the service worker logs no error", workerErrors.length === 0, workerErrors.join("\n"));

await context.close();
await server.stop(true);
finish();
