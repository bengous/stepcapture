// The card that asks an expected result: it opens under the element pointed at, with the keyboard, in the theme, on a
// page whose policy refuses every style; Enter adds the step with the words typed, Esc or a click outside adds none;
// nothing typed in it reaches the page; the step's screenshot does not show it. Asked from the popup and from the
// side panel, whose Esc cancels the pointing in the page while it keeps the keyboard. On the kit's pages, in
// Playwright's Chromium with the unpacked extension. Usage: bun e2e/expect-card.e2e.ts (after bun run build).
import type { CDPSession, Page } from "playwright";

import { DARK } from "../src/theme/palette.ts";
import { answerExpected, expectCardOpen, launch, popupDriver, rgbOf, startApp } from "./kit.ts";
import { colourIn } from "./pixels.ts";
import { checker, partOf, storeOf, until } from "./widget-kit.ts";

const NOTE = "Le message de réussite s'affiche";
/** The card's surface in the theme's dark scheme, as a screenshot shows it. */
const CARD_FILL = rgbOf(DARK.surface) as [number, number, number];

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { check, failures } = checker();
const { session, stepCount } = storeOf(worker);
const id = new URL(worker.url()).host;

/** The keys and text events the page itself heard, by listeners on its window, capturing, as a page's own would be. */
const heard = (app: Page): Promise<string[]> =>
  app.evaluate(() => (globalThis as unknown as { heard: string[] }).heard.splice(0));

async function listenAsPage(app: Page): Promise<void> {
  await app.evaluate(() => {
    const list: string[] = [];
    (globalThis as unknown as { heard: string[] }).heard = list;
    for (const type of ["keydown", "keyup", "input", "beforeinput", "focusin", "click"]) {
      globalThis.addEventListener(type, () => list.push(type), true);
    }
  });
}

/** The screenshot stored for step `index`, as a data URL. */
async function shotOf(index: number): Promise<string | null> {
  const key = (await session())?.steps[index]?.shot ?? null;
  if (key === null) {
    return null;
  }
  const data: unknown = await worker.evaluate(
    async (named) => (await chrome.storage.local.get(named))[named] ?? null,
    key,
  );
  return typeof data === "string" ? data : null;
}

/** Where the card is drawn, through DevTools, which sees into its closed shadow root. */
const cardBox = (cdp: CDPSession): ReturnType<typeof partOf> => partOf(cdp, "class", "expect-card");

// Images are read in a blank page: the strict page refuses them.
const reader = await context.newPage();
const app = await context.newPage();
const cdp = await context.newCDPSession(app);
await app.goto(`${origin}/strict`);
await app.bringToFront();
await popup.open();
await popup.start("Carte du résultat attendu");
await until("the first step", async () => (await stepCount()) >= 1);
await listenAsPage(app);

// The page as it is drawn without the card: its own text shares the card's dark colour.
const bare = `data:image/png;base64,${(await app.screenshot()).toString("base64")}`;
// From the popup, still open: the card opens under the element, styled on a page that refuses every style, with the
// keyboard.
await popup.click("#pick");
await Bun.sleep(400);
await app.locator(".toast").click();
check("the element clicked opens the card", await until("the card", () => expectCardOpen(app)));
const box = await cardBox(cdp);
const toast = await app.locator(".toast").boundingBox();
check(
  "the card is drawn in its own style on a page whose policy refuses every style, under the element",
  box !== null &&
    toast !== null &&
    Math.abs(box.width - 360) <= 1 &&
    box.y >= toast.y + toast.height,
  JSON.stringify({ box, toast }),
);
const drawn = await app.screenshot();
const inPage = await colourIn(
  reader,
  `data:image/png;base64,${drawn.toString("base64")}`,
  box ?? { x: 0, y: 0, width: 1, height: 1 },
  CARD_FILL,
);
const before = await stepCount();
await heard(app);
await app.keyboard.type(NOTE);
const heardTyping = await heard(app);
check(
  "the page hears none of the keys typed in the card",
  heardTyping.length === 0,
  heardTyping.join(", "),
);
await app.keyboard.press("Enter");
await until("the expected result", async () => (await stepCount()) > before);
const added = (await session())?.steps[before];
check(
  "Enter adds the expected result with the words typed",
  added?.kind === "expect" && added.note === NOTE && !(await expectCardOpen(app)),
  JSON.stringify({ kind: added?.kind, note: added?.note }),
);
const shot = await shotOf(before);
const inShot = shot === null || box === null ? -1 : await colourIn(reader, shot, box, CARD_FILL);
const inBare = box === null ? -1 : await colourIn(reader, bare, box, CARD_FILL);
check(
  "the step's screenshot does not show the card, which a screenshot of the page taken meanwhile does",
  inPage > 2000 && inShot >= 0 && inShot <= inBare + 50,
  `page with the card ${String(inPage)}, without ${String(inBare)}, step ${String(inShot)}`,
);

// Esc, then a click outside, cancel: no step.
for (const [how, cancel] of [
  ["Esc", () => app.keyboard.press("Escape")],
  ["a click outside the card", () => app.mouse.click(5, 5)],
] as const) {
  const count = await stepCount();
  await popup.open();
  await popup.click("#pick");
  await Bun.sleep(400);
  await app.locator("caption").click();
  await until("the card", () => expectCardOpen(app));
  await app.keyboard.type("Rien");
  await Bun.sleep(700);
  await cancel();
  await Bun.sleep(800);
  check(
    `${how} closes the card and adds no step`,
    !(await expectCardOpen(app)) && (await stepCount()) === count,
    String(await stepCount()),
  );
}

// A double click on the element: its second click is not taken for a click outside the card.
await popup.open();
await popup.click("#pick");
await Bun.sleep(400);
const beforeDouble = await stepCount();
await app.locator("caption").dblclick();
await Bun.sleep(800);
check("a double click on the element leaves the card open", await expectCardOpen(app));
await app.keyboard.type("Deux clics");
await app.keyboard.press("Enter");
await until("the step", async () => (await stepCount()) > beforeDouble);
check(
  "and the keyboard still types in it",
  (await session())?.steps.at(-1)?.note === "Deux clics",
  (await session())?.steps.at(-1)?.note ?? "",
);

// From the side panel, which keeps the keyboard: Esc there cancels the pointing in the page; the card works after.
const panel = await context.newPage();
await panel.goto(`chrome-extension://${id}/popup.html?surface=panel`);
await panel.waitForSelector("#pick:not([hidden])");
await panel.click("#pick");
const pointing = (): Promise<boolean> =>
  app.evaluate(() => document.querySelector("[data-stepcapture-notice]") !== null);
check("the side panel's button starts the pointing in the page", await until("pointing", pointing));
await panel.keyboard.press("Escape");
check(
  "Esc in the side panel cancels the pointing in the page",
  await until("the pointing to end", async () => !(await pointing())),
);
const fromPanel = await stepCount();
await panel.click("#pick");
await until("pointing", pointing);
await app.locator(".badge").click();
await answerExpected(app, "Le dossier est en attente");
await until("the expected result", async () => (await stepCount()) > fromPanel);
check(
  "pointed from the side panel, the card adds the expected result",
  (await session())?.steps[fromPanel]?.note === "Le dossier est en attente",
);

await context.close();
await server.stop(true);
if (failures.length > 0) {
  console.log(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll checks of the expected result's card passed.");
