// The areas the person hides on the report's screenshots: `steps.html` written by `sessionHtml` for the steps of
// `src/html-report/fixture.ts`, steps 3 and 4 showing the same screenshot, step 6 its own, each with a secret. On a
// narrow screen, where the screenshots show smaller than they are, the checks hide areas with the mouse, set aside the
// steps they were drawn on, take one away from the other step, print and save, and read the images: every pixel of
// each area is painted over, no pixel around it, in the page printed and in every copy of the image the file saved
// holds, a step set aside included.
// Usage: bun e2e/report-hiding.e2e.ts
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
  near,
  open,
  pickerStandIn,
  pixelOf,
  savedCount,
  savedPages,
  shown,
  shownSource,
  sourcesOf,
  step,
  writeReport,
} from "./report-page.ts";

const { check, finish } = checks();

const VIEW = { width: 1280, height: 800 };
const RED = [220, 30, 30] as const;
const GRAPHITE = hex(PAGE.hiddenArea);

const browser = await chromium.launch({ channel: "chromium", headless: true });
const folder = await mkdtemp(join(tmpdir(), "stepcapture-hiding-"));

/** One screenshot per step: steps 3 and 4 share one with a red band, step 6 has a red block of its own. */
async function screenshots(): Promise<string[]> {
  const page = await browser.newPage({ viewport: VIEW });
  const shot = async (body: string): Promise<string> => {
    await page.setContent(`<body style="margin: 0; font: 48px sans-serif">${body}</body>`);
    return `data:image/png;base64,${(await page.screenshot()).toString("base64")}`;
  };
  const red = `rgb(${RED.join(",")})`;
  const shared = await shot(
    `<h1>Steps 3 and 4</h1><div style="margin-top: 40px; height: 120px; background: ${red}">SECRET 4242</div>`,
  );
  const own = await shot(
    `<h1>Step 6</h1><div style="margin: 200px 0 0 600px; width: 300px; height: 100px; background: ${red}"></div>`,
  );
  const shots: string[] = [];
  for (const at of SESSION.steps.keys()) {
    shots.push(
      at === 2 || at === 3
        ? shared
        : at === 5
          ? own
          : await shot(`<h1>Step ${String(at + 1)}</h1>`),
    );
  }
  await page.close();
  return shots;
}

const images = await screenshots();
const [shared = "", own = ""] = [images[2], images[5]];
const exported = join(folder, "steps.html");
await writeReport(exported, { ...SESSION, name: "Masquer" }, images);

/** The areas drawn over a step's screenshot, as rectangles in its pixels. */
const areasShown = (page: Page, ref: number): Promise<number[][]> =>
  page.$$eval(`${step(ref)} svg.marks rect.mark-area`, (rects) =>
    rects.map((rect) =>
      ["x", "y", "width", "height"].map((name) => Number(rect.getAttribute(name))),
    ),
  );

/**
 * How many pixels of `painted` are wrong: inside `rect`, not the hidden area's colour; in the ring of two pixels
 * around it, not the pixel of `original`.
 */
const wrongPixels = (page: Page, painted: string, original: string, rect: readonly number[]) =>
  page.evaluate(
    async ([one, other, [x = 0, y = 0, w = 0, h = 0], colour]) => {
      const [after, before] = await Promise.all(
        [one, other].map(async (url) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const drawing = canvas.getContext("2d");
          drawing?.drawImage(image, 0, 0);
          return drawing?.getImageData(0, 0, canvas.width, canvas.height) ?? new ImageData(1, 1);
        }),
      );
      if (after === undefined || before === undefined) {
        return { inside: -1, ring: -1 };
      }
      let inside = 0;
      let ring = 0;
      for (let py = Math.max(0, y - 2); py < Math.min(after.height, y + h + 2); py += 1) {
        for (let px = Math.max(0, x - 2); px < Math.min(after.width, x + w + 2); px += 1) {
          const start = (py * after.width + px) * 4;
          const within = px >= x && px < x + w && py >= y && py < y + h;
          // Inside, the hidden area's colour; around it, the pixel as taken.
          const wrong = [0, 1, 2].some((channel) =>
            within
              ? Math.abs((after.data[start + channel] ?? 0) - (colour[channel] ?? 0)) > 8
              : Math.abs((after.data[start + channel] ?? 0) - (before.data[start + channel] ?? 0)) >
                2,
          );
          if (wrong && within) {
            inside += 1;
          } else if (wrong) {
            ring += 1;
          }
        }
      }
      return { inside, ring };
    },
    [painted, original, rect, GRAPHITE] as const,
  );

// A narrow screen: the screenshots show at about half their size.
const context = await browser.newContext({ viewport: { width: 760, height: 900 } });
await context.addInitScript(pickerStandIn);
const first = await open(context, exported);
const { page } = first;
await page.click("[data-action=edit]");

await page.click(`${step(2)} [data-tool=hide]`);
check(
  "with the tool picked, the page says in words that a hidden area is for good once saved",
  await shown(page, `${step(2)} .hide-note`),
);
await drag(page, 2, [0.1, 0.17], [0.6, 0.29]);
const reach = (await page.locator(".notice").textContent()) ?? "";
check(
  "the page says how far an area reached: the steps that show the same screenshot, and no other",
  reach.startsWith("Zone masquée sur 2 étapes") &&
    (
      await page
        .locator(`${step(3)} .area-line`)
        .first()
        .textContent()
    )?.includes("2 étapes") === true,
  reach,
);
// Released past the image's right edge: the area stops at the edge.
await drag(page, 2, [0.8, 0.5], [1.1, 0.6]);
const [band = [], edge = []] = await areasShown(page, 2);
check(
  "an area dragged past the image's edge stops at it",
  (edge[0] ?? 0) + (edge[2] ?? 0) === VIEW.width,
  edge.join(" "),
);
check(
  "the areas hidden on a step are hidden on the step that shows the same screenshot, each with its ✕ there",
  (await drawn(page, 3)) === "area area" &&
    (await page.locator(`${step(3)} .area-line [data-action=unhide]`).count()) === 2 &&
    (await page.locator(`${step(1)} svg.marks`).count()) === 0,
);
await page.click(`${step(3)} .area-line:nth-child(2) [data-action=unhide]`);
check(
  "an area is shown again from the other step, on both",
  (await drawn(page, 2)) === "area" && (await drawn(page, 3)) === "area",
);
await page.keyboard.press("Control+Z");
check("Ctrl+Z hides it again", (await drawn(page, 2)) === "area area");

await page.click(`${step(5)} [data-tool=hide]`);
await drag(page, 5, [0.45, 0.3], [0.73, 0.5]);
await page.keyboard.press("Escape");
await page.click(`${step(2)} [data-action=remove]`);
await page.click(`${step(5)} [data-action=remove]`);
check(
  "an area stays hidden when the step it was drawn on is set aside",
  (await drawn(page, 3)) === "area area",
);

// Printing: the PDF export prints the page once its screenshots hold the areas painted over.
await page.evaluate(() => {
  Object.assign(window, {
    printed: [] as string[],
    print: () => {
      for (const image of document.querySelectorAll<HTMLImageElement>("#shot-3 img, #shot-4 img")) {
        (window as unknown as { printed: string[] }).printed.push(image.src);
      }
    },
  });
});
await page.click(".toolbar .menu summary");
await page.click("[data-export=pdf]");
await page.waitForFunction(() => (window as unknown as { printed: string[] }).printed.length > 0);
const printed = await page.evaluate(() => (window as unknown as { printed: string[] }).printed);
const centre = [
  (band[0] ?? 0) + Math.round((band[2] ?? 0) / 2),
  (band[1] ?? 0) + Math.round((band[3] ?? 0) / 2),
] as const;
check(
  "the page printed shows the screenshots painted over, not the image under a bar",
  printed.length === 2 &&
    (await Promise.all(printed.map((src) => pixelOf(page, src, ...centre)))).every((pixel) =>
      near(pixel, GRAPHITE),
    ) &&
    near(await pixelOf(page, shared, ...centre), RED),
  printed.length === 0
    ? "nothing printed"
    : String(await pixelOf(page, printed[0] ?? "", ...centre)),
);
check(
  "and so does the page on the screen, once painted",
  (await shownSource(page, 3)) === printed[0] && (await shownSource(page, 2)) === printed[0],
);

await page.click(".cover .when");
await page.keyboard.press("Control+S");
await savedCount(page, 1);
const [saved = ""] = await savedPages(page);
const sources = sourcesOf(saved);
const [twin = "", setAside = ""] = [sources[2] ?? "", sources[5] ?? ""];
check(
  "the saved file holds no copy of an image with areas hidden: the steps set aside are painted too",
  !saved.includes(shared.slice(-2000)) &&
    !saved.includes(own.slice(-2000)) &&
    sources[3] === twin &&
    twin !== shared &&
    setAside !== own,
);
const bandPixels = await wrongPixels(page, twin, shared, band);
const edgePixels = await wrongPixels(page, twin, shared, edge);
const [ownArea = []] = await areasShown(page, 5);
const ownPixels = await wrongPixels(page, setAside, own, ownArea);
check(
  "every pixel of each area is painted over, and none of the two pixels around it",
  [bandPixels, edgePixels, ownPixels].every(({ inside, ring }) => inside === 0 && ring === 0),
  JSON.stringify({ bandPixels, edgePixels, ownPixels }),
);

const savedFile = join(folder, "saved.html");
await writeFile(savedFile, saved);
const reopened = await open(context, savedFile);
await reopened.page.click("[data-action=edit]");
check(
  "the saved file draws no area: its images hold them",
  (await reopened.page.locator("svg.marks").count()) === 0 &&
    (await reopened.page.locator(".area-line").count()) === 0,
);
await reopened.page.click(".cover .when");
await reopened.page.keyboard.press("Control+S");
await savedCount(reopened.page, 1);
const [savedAgain = ""] = await savedPages(reopened.page);
check(
  "saved again, it keeps the painted images as they were",
  sourcesOf(savedAgain)[2] === twin && sourcesOf(savedAgain)[5] === setAside,
);

check(
  "nothing was asked of the network, and nothing logged",
  [first, reopened].every(
    (watched) => watched.elsewhere.length === 0 && watched.console.length === 0,
  ),
  [first, reopened].flatMap((watched) => [...watched.elsewhere, ...watched.console]).join("\n"),
);

await browser.close();
await rm(folder, { recursive: true, force: true });
finish();
