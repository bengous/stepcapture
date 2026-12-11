// The marks the person draws on the report's screenshots: `steps.html` written by `sessionHtml` for the steps of
// `src/html-report/fixture.ts`, steps 3 and 4 showing the same screenshot, whose top band holds a secret. The checks
// draw with the mouse an arrow, a frame and a text, undo and redo them, change a text and take a mark away with the
// keyboard, hide the band on step 3, save, and read the saved file: the band's pixels are gone from both images, and
// the marks open, print, and save again. They also show that a change redraws only the step it changes, the
// screenshot's image kept.
// Usage: bun e2e/report-marks.e2e.ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium } from "playwright";
import type { Page } from "playwright";

import { SESSION } from "../src/html-report/fixture.ts";
import { PAGE } from "../src/theme/palette.ts";
import {
  checks,
  open,
  pickerStandIn,
  savedCount,
  savedPages,
  shown,
  type,
  writeReport,
} from "./report-page.ts";

const { check, finish } = checks();

const VIEW = { width: 1280, height: 800 };
/** The band at the top of the shared screenshot, in its pixels, and its colour. */
const SECRET = { height: 100, rgb: [220, 30, 30] as const };

const browser = await chromium.launch({ channel: "chromium", headless: true });
const folder = await mkdtemp(join(tmpdir(), "stepcapture-marks-"));

/** One screenshot per step, steps 3 and 4 sharing theirs, which holds the secret band. */
async function screenshots(): Promise<string[]> {
  const page = await browser.newPage({ viewport: VIEW });
  const shot = async (body: string): Promise<string> => {
    await page.setContent(`<body style="margin: 0; font: 48px sans-serif">${body}</body>`);
    return `data:image/png;base64,${(await page.screenshot()).toString("base64")}`;
  };
  const shared = await shot(
    `<div style="height: ${String(SECRET.height)}px; background: rgb(${SECRET.rgb.join(",")})">SECRET 4242</div><h1>Steps 3 and 4</h1>`,
  );
  const shots: string[] = [];
  for (const at of SESSION.steps.keys()) {
    shots.push(at === 2 || at === 3 ? shared : await shot(`<h1>Step ${String(at + 1)}</h1>`));
  }
  await page.close();
  return shots;
}

const images = await screenshots();
const original = images[2] ?? "";
const exported = join(folder, "steps.html");
await writeReport(exported, { ...SESSION, name: "Annoter" }, images);

const step = (ref: number): string => `article.step[data-ref="${String(ref)}"]`;

/** Drags on a step's screenshot from one point to another, each a fraction of the image's width and height. */
async function drag(
  page: Page,
  ref: number,
  from: readonly [number, number],
  to: readonly [number, number],
): Promise<void> {
  const image = page.locator(`${step(ref)} figure.shot img`);
  // In the middle of the screen, away from the bar that stays at its top.
  await image.evaluate((node) => {
    node.scrollIntoView({ block: "center", behavior: "instant" });
  });
  const box = await image.boundingBox();
  if (box === null) {
    throw new Error(`Step ${String(ref + 1)} shows no screenshot.`);
  }
  const at = ([x, y]: readonly [number, number]): [number, number] => [
    box.x + x * box.width,
    box.y + y * box.height,
  ];
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 5 });
  await page.mouse.up();
}

/** The marks a step's screenshot shows, by their class, in order. */
const drawn = (page: Page, ref: number): Promise<string> =>
  page.$$eval(`${step(ref)} svg.marks > *`, (shapes) =>
    shapes.map((shape) => shape.getAttribute("class")).join(" "),
  );

/** The texts written on a step's screenshot. */
const texts = (page: Page, ref: number): Promise<string> =>
  page.$$eval(`${step(ref)} svg.marks text`, (found) =>
    found.map((text) => text.textContent).join(" "),
  );

/** The colour of a pixel of a screenshot as the page holds it, `[x, y]` in its pixels. */
const pixelOf = (page: Page, src: string, x: number, y: number): Promise<number[]> =>
  page.evaluate(
    async ([url, left, top]) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      context?.drawImage(image, 0, 0);
      return [...(context?.getImageData(left, top, 1, 1).data ?? [])].slice(0, 3);
    },
    [src, x, y] as const,
  );

const near = (pixel: readonly number[], rgb: readonly number[]): boolean =>
  pixel.length === 3 && pixel.every((value, at) => Math.abs(value - (rgb[at] ?? 0)) <= 8);

const hex = (colour: string): number[] =>
  [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16));

/** The screenshots' `src` of a saved page, by step. */
const sourcesOf = (saved: string): string[] =>
  [...saved.matchAll(/<figure class="shot" id="shot-\d+">.*?<img\s+src="([^"]+)"/gsu)].map(
    (found) => found[1] ?? "",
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
    (await page.locator(`${step(4)}`).getAttribute("data-phase")) === "then",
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
const arrow = page.locator(`${step(0)} svg.marks line`).last();
const ends = await Promise.all(["x1", "y1", "x2", "y2"].map((name) => arrow.getAttribute(name)));
check(
  "a drag draws an arrow, placed in the screenshot's own pixels",
  (await drawn(page, 0)) === "mark-shape" &&
    [320, 200, 640, 400].every((value, at) => Math.abs(Number(ends[at]) - value) <= 3),
  ends.join(" "),
);
await drag(page, 0, [0.6, 0.6], [0.601, 0.601]);
check("a drag too short to be meant draws nothing", (await drawn(page, 0)) === "mark-shape");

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
  (await drawn(page, 0)) === "mark-shape mark-shape mark-label" &&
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

// Undoing, outside a field.
await page.click(".cover .when");
await page.keyboard.press("Control+Z");
check("Ctrl+Z takes the text typed back", (await texts(page, 0)) === "Texte");
await page.keyboard.press("Control+Z");
await page.keyboard.press("Control+Z");
check("then the text, then the frame", (await drawn(page, 0)) === "mark-shape");
await page.keyboard.press("Control+Shift+Z");
await page.keyboard.press("Control+Shift+Z");
await page.keyboard.press("Control+Shift+Z");
check(
  "Ctrl+Maj+Z gives them back",
  (await drawn(page, 0)) === "mark-shape mark-shape mark-label" &&
    (await texts(page, 0)) === "Prix",
);

// The keyboard: the list under the screenshot.
await type(page, `${step(0)} .label-input`, "Prix TTC");
check("a text is changed in its field", (await texts(page, 0)) === "Prix TTC");
await page.locator(`${step(0)} .mark-list li:nth-child(2) [data-action=unmark]`).focus();
await page.keyboard.press("Enter");
check(
  "a mark is taken away with its ✕, from the keyboard",
  (await drawn(page, 0)) === "mark-shape mark-label" &&
    (await page.locator(`${step(0)} .mark-list li`).count()) === 2,
);

// Hiding.
check(
  "an area is hidden only on a screenshot inside the page",
  (await page.locator(`${step(2)} [data-tool=hide]`).count()) === 1,
);
await page.click(`${step(2)} [data-tool=hide]`);
// From the image's corner to past its right edge: a point outside it is taken at its edge.
await drag(page, 2, [0.003, 0.003], [1.05, (SECRET.height + 4) / VIEW.height]);
check(
  "an area hidden on a step is hidden on every step that shows the same screenshot, and on no other",
  (await drawn(page, 2)) === "mark-area" &&
    (await drawn(page, 3)) === "mark-area" &&
    (await page.locator(`${step(1)} svg.marks`).count()) === 0,
  `${await drawn(page, 2)} | ${await drawn(page, 3)}`,
);
await page.keyboard.press("Escape");

await page.click(".cover .when");
await page.keyboard.press("Control+S");
await savedCount(page, 1);
const [saved = ""] = await savedPages(page);
const sources = sourcesOf(saved);
const burned = sources[2] ?? "";
check(
  "the saved file holds none of the hidden pixels: the screenshot is saved painted over, once for both steps",
  !saved.includes(original.slice(-2000)) &&
    burned.startsWith("data:image/png;base64,") &&
    burned !== original &&
    sources[3] === burned,
  `${String(sources.length)} screenshots`,
);
check(
  "the band is painted in the hidden area's colour, and the rest of the screenshot is as taken",
  near(await pixelOf(page, original, 640, 50), SECRET.rgb) &&
    near(await pixelOf(page, burned, 640, 50), hex(PAGE.hiddenArea)) &&
    near(await pixelOf(page, burned, 5, 5), hex(PAGE.hiddenArea)) &&
    near(await pixelOf(page, burned, 640, 700), await pixelOf(page, original, 640, 700)),
);
check(
  "while the page is open, Ctrl+Z still shows the band",
  await (async () => {
    await page.keyboard.press("Control+Z");
    const back = (await drawn(page, 2)) === "" && (await drawn(page, 3)) === "";
    await page.keyboard.press("Control+Shift+Z");
    return back;
  })(),
);

// The saved file.
const savedFile = join(folder, "saved.html");
await writeFile(savedFile, saved);
const reopened = await open(context, savedFile);
const again = reopened.page;
check(
  "the saved file opens with the marks, and the hidden area in the screenshots themselves",
  (await drawn(again, 0)) === "mark-shape mark-label" &&
    (await texts(again, 0)) === "Prix TTC" &&
    (await again.locator(`${step(2)} svg.marks`).count()) === 0 &&
    (await again.locator(`${step(4)}`).getAttribute("data-phase")) === "then",
);

await again.emulateMedia({ media: "print" });
const printed = await again.locator(`${step(0)} .picture`).screenshot();
await again.emulateMedia({ media: "screen" });
const yellow = hex(PAGE.highlight);
const printedYellow = await again.evaluate(
  async ([png, rgb]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const drawing = canvas.getContext("2d");
    drawing?.drawImage(image, 0, 0);
    const data = drawing?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
    let count = 0;
    for (let at = 0; at < data.length; at += 4) {
      if ([0, 1, 2].every((one) => Math.abs((data[at + one] ?? 0) - (rgb[one] ?? 0)) <= 24)) {
        count += 1;
      }
    }
    return count;
  },
  [printed.toString("base64"), yellow] as const,
);
check(
  "printed, as the PDF export does, the screenshot shows its marks",
  printedYellow > 200 && !(await shown(again, ".mark-tools")),
  `${String(printedYellow)} yellow pixels`,
);

await again.click("[data-action=edit]");
await again.click(`${step(1)} [data-tool=box]`);
await drag(again, 1, [0.1, 0.1], [0.3, 0.3]);
await again.click(".cover .when");
await again.keyboard.press("Control+S");
await savedCount(again, 1);
const [savedTwice = ""] = await savedPages(again);
const savedTwiceFile = join(folder, "saved-twice.html");
await writeFile(savedTwiceFile, savedTwice);
const third = await open(context, savedTwiceFile);
check(
  "the saved file is marked and saved again, keeping what it had",
  (await drawn(third.page, 0)) === "mark-shape mark-label" &&
    (await drawn(third.page, 1)) === "mark-shape" &&
    sourcesOf(savedTwice)[2] === burned &&
    sourcesOf(savedTwice)[3] === burned,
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
