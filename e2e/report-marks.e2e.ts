// The marks the person draws on the report's screenshots: `steps.html` written by `sessionHtml` for the steps of
// `src/html-report/fixture.ts`. The checks draw with the mouse an arrow, a frame and a text, undo and redo them, move
// one, change a text and take a mark away with the keyboard, read which line is which mark, save, and read the saved
// file: the marks open, print, and save again. They also show that a change redraws only the step it changes, the
// screenshot's image kept. Hiding an area is `report-hiding.e2e.ts`.
// Usage: bun e2e/report-marks.e2e.ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium } from "playwright";
import type { Page } from "playwright";

import { SESSION } from "../src/html-report/fixture.ts";
import { PAGE } from "../src/theme/palette.ts";
import { checks } from "./checks.ts";
import {
  drag,
  drawn,
  hex,
  open,
  pickerStandIn,
  savedCount,
  savedPages,
  shown,
  step,
  type,
  writeReport,
} from "./report-page.ts";

const { check, finish } = checks();

const VIEW = { width: 1280, height: 800 };

const browser = await chromium.launch({ channel: "chromium", headless: true });
const folder = await mkdtemp(join(tmpdir(), "stepcapture-marks-"));

/** One screenshot per step: a page that says which. */
async function screenshots(): Promise<string[]> {
  const page = await browser.newPage({ viewport: VIEW });
  const shots: string[] = [];
  for (const at of SESSION.steps.keys()) {
    await page.setContent(`<h1 style="font: 48px sans-serif">Step ${String(at + 1)}</h1>`);
    shots.push(`data:image/png;base64,${(await page.screenshot()).toString("base64")}`);
  }
  await page.close();
  return shots;
}

const exported = join(folder, "steps.html");
await writeReport(exported, { ...SESSION, name: "Annoter" }, await screenshots());

/** The texts written on a step's screenshot, a tag's lines joined by a space. */
const texts = (page: Page, ref: number): Promise<string> =>
  page.$$eval(`${step(ref)} svg.marks .mark-label > text`, (found) =>
    found.map((text) => (text.textContent ?? "").replaceAll(/\s+/gu, " ").trim()).join(" | "),
  );

/** Attributes of each element `selector` finds in a step's layer of marks, as numbers. */
const numbers = (
  page: Page,
  ref: number,
  selector: string,
  names: readonly string[],
): Promise<number[][]> =>
  page.$$eval(
    `${step(ref)} svg.marks ${selector}`,
    (found, wanted) => found.map((one) => wanted.map((name) => Number(one.getAttribute(name)))),
    names,
  );

/** How many pixels of a PNG are within 24 of `rgb`, counted by the page. */
const pixelsLike = (page: Page, png: Buffer, rgb: readonly number[]): Promise<number> =>
  page.evaluate(
    async ([base64, colour]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const drawing = canvas.getContext("2d");
      drawing?.drawImage(image, 0, 0);
      const data = drawing?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
      let count = 0;
      for (let at = 0; at < data.length; at += 4) {
        if ([0, 1, 2].every((one) => Math.abs((data[at + one] ?? 0) - (colour[one] ?? 0)) <= 24)) {
          count += 1;
        }
      }
      return count;
    },
    [png.toString("base64"), rgb] as const,
  );

const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
await context.addInitScript(pickerStandIn);
const first = await open(context, exported);
const { page } = first;

check(
  "reading, the screenshots have no tools, and none is drawn on",
  !(await shown(page, ".mark-tools")) && (await page.locator("svg.marks").count()) === 0,
);

// Probes for what a change draws again: a step's node, and its screenshot's image, each tagged.
const tag = (selector: string): Promise<void> =>
  page.locator(selector).evaluate((node) => {
    Object.assign(node, { probe: true });
  });
const tagged = (selector: string): Promise<boolean> =>
  page.locator(selector).evaluate((node) => "probe" in node);

await page.click("[data-action=edit]");
await tag(step(5));
await tag(`${step(4)} figure.shot img`);
await tag(step(4));
await page.click(`${step(4)} [data-action=phase][data-phase=then]`);
check(
  "a change draws again only the step it changes, which keeps its screenshot's image",
  (await tagged(step(5))) &&
    !(await tagged(step(4))) &&
    (await tagged(`${step(4)} figure.shot img`)) &&
    (await page.locator(step(4)).getAttribute("data-phase")) === "then",
);

// Drawing.
await page.click(`${step(0)} [data-tool=arrow]`);
check(
  "a tool picked is pressed, and the screenshot it draws on says so",
  (await page.locator(`${step(0)} [data-tool=arrow]`).getAttribute("aria-pressed")) === "true" &&
    (await page.locator(`${step(0)} .picture.drawing`).count()) === 1 &&
    (await page.locator(".picture.drawing").count()) === 1,
);
await drag(page, 0, [0.25, 0.25], [0.5, 0.5]);
const [ends = []] = await numbers(page, 0, ".mark-arrow line:nth-of-type(2)", [
  "x1",
  "y1",
  "x2",
  "y2",
]);
check(
  "a drag draws an arrow, placed in the screenshot's own pixels",
  (await drawn(page, 0)) === "arrow" &&
    [320, 200, 640, 400].every((value, at) => Math.abs((ends[at] ?? 0) - value) <= 3),
  ends.join(" "),
);
const arrowColour = await page
  .locator(`${step(0)} .mark-arrow line:nth-of-type(2)`)
  .evaluate((line) => getComputedStyle(line).stroke);
check(
  "a mark is the theme's red pen, not the yellow that says where the step acted",
  arrowColour === `rgb(${hex(PAGE.annotation).join(", ")})`,
  arrowColour,
);
await drag(page, 0, [0.6, 0.6], [0.601, 0.601]);
check("a drag too short to be meant draws nothing", (await drawn(page, 0)) === "arrow");

await page.click(`${step(0)} [data-tool=box]`);
check(
  "picking another tool puts the first down",
  (await page.locator(`${step(0)} [data-tool][aria-pressed=true]`).count()) === 1 &&
    (await page.locator(`${step(0)} [data-tool=box]`).getAttribute("aria-pressed")) === "true",
);
await drag(page, 0, [0.7, 0.8], [0.3, 0.4]);
await page.click(`${step(0)} [data-tool=label]`);
await drag(page, 0, [0.4, 0.2], [0.4, 0.2]);
check(
  "a click with the text tool writes a text there, its field ready to type in",
  (await drawn(page, 0)) === "arrow box label" &&
    (await page.evaluate(() => document.activeElement?.getAttribute("data-field"))) === "label",
);
await page.keyboard.type("Prix");
check(
  "what is typed shows on the screenshot",
  (await texts(page, 0)) === "Prix",
  await texts(page, 0),
);
await page.keyboard.press("Escape");
check(
  "Échap puts the tool down",
  (await page.locator(".picture.drawing").count()) === 0 &&
    (await page.locator("[data-tool][aria-pressed=true]").count()) === 0,
);

// Set aside and put back, a step keeps what was drawn on it.
await page.click(`${step(0)} [data-action=remove]`);
await page.click("nav.index [data-action=restore]");
check(
  "a step set aside and put back keeps its marks",
  (await drawn(page, 0)) === "arrow box label",
  await drawn(page, 0),
);
await page.keyboard.press("Control+Z");
await page.keyboard.press("Control+Z");

// Undoing, outside a field.
await page.click(".cover .when");
await page.keyboard.press("Control+Z");
check("Ctrl+Z takes the text typed back", (await texts(page, 0)) === "Texte");
await page.keyboard.press("Control+Z");
await page.keyboard.press("Control+Z");
check("then the text, then the frame", (await drawn(page, 0)) === "arrow");
await page.keyboard.press("Control+Shift+Z");
await page.keyboard.press("Control+Shift+Z");
await page.keyboard.press("Control+Shift+Z");
check(
  "Ctrl+Maj+Z gives them back",
  (await drawn(page, 0)) === "arrow box label" && (await texts(page, 0)) === "Prix",
);

// Which line is which mark.
const said = (selector: string): Promise<string> =>
  page.$$eval(`${step(0)} ${selector}`, (all) =>
    all.map((one) => (one.textContent ?? "").trim()).join(" "),
  );
check(
  "each mark carries its number, the same as its line's under the screenshot",
  (await said(".mark-list .mark-index")) === "1 2 3" &&
    (await said("svg.marks .mark-number text")) === "1 2 3",
);
await page.hover(`${step(0)} .mark-list li[data-mark="1"]`);
check(
  "the pointer on a line lights its mark, and that one only",
  (await page.locator(`${step(0)} .mark-shape[data-lit]`).count()) === 1 &&
    (await page.locator(`${step(0)} .mark-box[data-lit]`).count()) === 1,
);

// Moving: the frame dragged by its top edge, with no tool picked.
const boxEdge = `.mark-box rect:nth-of-type(2)`;
const [before = []] = await numbers(page, 0, boxEdge, ["x", "y"]);
const edge = await page.locator(`${step(0)} svg.marks ${boxEdge}`).boundingBox();
const shown0 = await page.locator(`${step(0)} figure.shot img`).boundingBox();
if (edge !== null && shown0 !== null) {
  const scale = shown0.width / VIEW.width;
  const start = { x: edge.x + edge.width / 2, y: edge.y + 1 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 100 * scale, start.y + 50 * scale, { steps: 5 });
  await page.mouse.up();
}
const [after = []] = await numbers(page, 0, boxEdge, ["x", "y"]);
check(
  "a mark dragged moves, in the screenshot's pixels, and opens no enlarged screenshot",
  Math.abs((after[0] ?? 0) - (before[0] ?? 0) - 100) <= 3 &&
    Math.abs((after[1] ?? 0) - (before[1] ?? 0) - 50) <= 3 &&
    !(await page.evaluate(() => location.hash.startsWith("#shot"))),
  `${before.join(",")} -> ${after.join(",")}`,
);
await page.click(".cover .when");
await page.keyboard.press("Control+Z");
const [back = []] = await numbers(page, 0, boxEdge, ["x", "y"]);
check("Ctrl+Z puts it back", back.join(",") === before.join(","), back.join(","));

// The keyboard: the list under the screenshot.
await type(page, `${step(0)} .label-input`, "Prix TTC");
check(
  "a text is changed in its field",
  (await texts(page, 0)) === "Prix TTC",
  await texts(page, 0),
);
await page.locator(`${step(0)} .mark-list li[data-mark="1"] [data-action=unmark]`).focus();
await page.keyboard.press("Enter");
check(
  "a mark is taken away with its ✕, from the keyboard",
  (await drawn(page, 0)) === "arrow label" &&
    (await page.locator(`${step(0)} .mark-list li`).count()) === 2,
);

// A long text near the right edge: it wraps, and its tag stays inside the image.
await page.click(`${step(1)} [data-tool=label]`);
await drag(page, 1, [0.97, 0.5], [0.97, 0.5]);
await page.keyboard.type(
  "Ce bouton doit rester visible même quand le panier est vide et la page étroite",
);
const [tagBox = []] = await numbers(page, 1, ".mark-label > rect", ["x", "width"]);
check(
  "a long text near the edge wraps, and its tag stays inside the screenshot",
  (tagBox[0] ?? -1) >= 0 &&
    (tagBox[0] ?? 0) + (tagBox[1] ?? 0) <= VIEW.width &&
    (await page.locator(`${step(1)} .mark-label tspan`).count()) > 1,
  tagBox.join(" "),
);
await page.click(`${step(1)} [data-tool=label]`);
await page.click("[data-action=read]");
check(
  "Lire puts the tool down and shows no number",
  (await page.locator(".picture.drawing").count()) === 0 &&
    !(await shown(page, `${step(0)} .mark-number`)),
);

await page.keyboard.press("Control+S");
await savedCount(page, 1);
const [saved = ""] = await savedPages(page);
const savedFile = join(folder, "saved.html");
await writeFile(savedFile, saved);
const reopened = await open(context, savedFile);
const again = reopened.page;
check(
  "the saved file opens with the marks",
  (await drawn(again, 0)) === "arrow label" &&
    (await texts(again, 0)) === "Prix TTC" &&
    (await drawn(again, 1)) === "label" &&
    (await again.locator(step(4)).getAttribute("data-phase")) === "then",
);

await again.emulateMedia({ media: "print" });
const printed = await again.locator(`${step(0)} .picture`).screenshot();
await again.emulateMedia({ media: "screen" });
const red = await pixelsLike(again, printed, hex(PAGE.annotation));
check(
  "printed, as the PDF export does, the screenshot shows its marks, with no number",
  red > 200 && !(await shown(again, ".mark-tools")) && !(await shown(again, ".mark-number")),
  `${String(red)} red pixels`,
);

await again.click("[data-action=edit]");
await again.click(`${step(2)} [data-tool=box]`);
await drag(again, 2, [0.1, 0.1], [0.3, 0.3]);
await again.click(".cover .when");
await again.keyboard.press("Control+S");
await savedCount(again, 1);
const [savedTwice = ""] = await savedPages(again);
const savedTwiceFile = join(folder, "saved-twice.html");
await writeFile(savedTwiceFile, savedTwice);
const third = await open(context, savedTwiceFile);
check(
  "the saved file is marked and saved again, keeping what it had",
  (await drawn(third.page, 0)) === "arrow label" && (await drawn(third.page, 2)) === "box",
);

check(
  "nothing was asked of the network, and nothing logged",
  [first, reopened, third].every(
    (watched) => watched.elsewhere.length === 0 && watched.console.length === 0,
  ),
  [first, reopened, third]
    .flatMap((watched) => [...watched.elsewhere, ...watched.console])
    .join("\n"),
);

await browser.close();
await rm(folder, { recursive: true, force: true });
finish();
