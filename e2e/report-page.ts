// What the checks of `steps.html` as a page share: a report written by `sessionHtml`, the function the export calls,
// opened from the disk in Playwright's Chromium and watched for any request and any message; Chrome's "Save as"
// window, which cannot be driven, stood in for; a field typed into as a person does; an export downloaded.
import { writeFile } from "node:fs/promises";

import type { BrowserContext, Page } from "playwright";

import { framedFile, shotFile } from "../src/export/report.ts";
import type { Highlight, Session } from "../src/export/session.ts";
import { encodeHtml } from "../src/html-report/html.ts";
import { sessionHtml } from "../src/html-report/render.ts";
import { reportShot } from "../src/html-report/shot.ts";

/** The checks of a file: each prints `ok` or `FAIL`; `finish` answers by the exit code. */
export function checks(): {
  check: (name: string, passed: boolean, detail?: string) => void;
  finish: () => never;
} {
  const failures: string[] = [];
  return {
    check: (name, passed, detail = "") => {
      console.log(
        `${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`,
      );
      if (!passed) {
        failures.push(name);
      }
    },
    finish: () => {
      if (failures.length > 0) {
        console.error(`\n${String(failures.length)} check(s) failed.`);
      }
      process.exit(failures.length > 0 ? 1 : 0);
    },
  };
}

/**
 * Writes `file`, the report of `session` with `images`, one data URL per step; `framed` is the step whose screenshot
 * is the one as taken, with the frame `highlight` drawn over it by the page.
 */
export async function writeReport(
  file: string,
  session: Session,
  images: readonly string[],
  framed?: { readonly at: number; readonly highlight: Highlight },
): Promise<void> {
  const json = JSON.stringify({
    ...session,
    steps: session.steps.map((step, at) => ({
      ...step,
      shot: shotFile(at, "png"),
      framedShot: at === framed?.at ? framedFile(at, "png") : null,
    })),
  });
  const shots = images.map((url, at) =>
    reportShot(shotFile(at, "png"), url, at === framed?.at ? framed.highlight : null),
  );
  await writeFile(file, encodeHtml(sessionHtml({ session, shots, json, version: "9.9.9" })));
}

/** What a page asked of anything but its own file, and what it logged: both stay empty. */
export interface Watched {
  readonly page: Page;
  readonly elsewhere: string[];
  readonly console: string[];
}

export async function open(context: BrowserContext, file: string): Promise<Watched> {
  const page = await context.newPage();
  const watched: Watched = { page, elsewhere: [], console: [] };
  page.on("request", (request) => {
    if (request.url() !== `file://${file}` && !request.url().startsWith("data:")) {
      watched.elsewhere.push(request.url());
    }
  });
  page.on("console", (message) => watched.console.push(`${message.type()}: ${message.text()}`));
  page.on("pageerror", (error) => watched.console.push(`error: ${error.message}`));
  await page.goto(`file://${file}`);
  return watched;
}

export const shown = (page: Page, selector: string): Promise<boolean> =>
  page.locator(selector).first().isVisible();

/** A field clicked with the mouse and typed into, as a person does; it is left by the next click or key. */
export async function type(page: Page, selector: string, text: string): Promise<void> {
  await page.locator(selector).click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(text);
}

/** Whether every image of the page decodes. */
export const allDecoded = (page: Page): Promise<boolean> =>
  page.evaluate(async () => {
    const images = [...document.images];
    for (const image of images) {
      image.loading = "eager";
    }
    // An image that does not decode is counted below, by its width.
    await Promise.all(images.map((image) => image.decode().catch(() => null)));
    return images.length > 0 && images.every((image) => image.naturalWidth > 0);
  });

/** Chrome's "Save as" window, replaced: the first save asks for a file and each save writes the page into it. */
export const pickerStandIn = (): void => {
  const saved: string[] = [];
  let asked = 0;
  Object.assign(window, {
    savedPages: saved,
    pickerAsked: () => asked,
    showSaveFilePicker: () => {
      asked += 1;
      return Promise.resolve({
        name: `report-${String(asked)}.html`,
        createWritable: () =>
          Promise.resolve({
            write: async (blob: Blob) => {
              saved.push(await blob.text());
            },
            close: () => Promise.resolve(),
          }),
      });
    },
  });
};

/** The pages saved through the stand-in, in order. */
export const savedPages = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { savedPages: string[] }).savedPages);

export const pickerAsked = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { pickerAsked: () => number }).pickerAsked());

/** Waits until the stand-in has saved `count` pages. */
export async function savedCount(page: Page, count: number): Promise<void> {
  await page.waitForFunction(
    (wanted) => (window as unknown as { savedPages: string[] }).savedPages.length === wanted,
    count,
  );
}

/** The text of an export, downloaded through the menu. */
export async function exportFile(from: Page, kind: string): Promise<string> {
  await from.click(".toolbar .menu summary");
  const [download] = await Promise.all([
    from.waitForEvent("download"),
    from.click(`[data-export=${kind}]`),
  ]);
  return Bun.file((await download.path()) ?? "").text();
}

/** A step's article in the report, by its index in the recording. */
export const step = (ref: number): string => `article.step[data-ref="${String(ref)}"]`;

/** Drags on a step's screenshot from one point to another, each a fraction of the image's width and height. */
export async function drag(
  page: Page,
  ref: number,
  from: readonly [number, number],
  to: readonly [number, number],
): Promise<void> {
  const image = page.locator(`${step(ref)} figure.shot img`);
  // In the middle of the screen, away from the bar that stays at its top, at once: the page scrolls smoothly.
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

/** What a step's screenshot shows drawn over it, in order: `arrow`, `box`, `label`, `area`. */
export const drawn = (page: Page, ref: number): Promise<string> =>
  page.$$eval(`${step(ref)} svg.marks > *`, (shapes) =>
    shapes
      .map((shape) =>
        shape.classList.contains("mark-area")
          ? "area"
          : (/\bmark-(arrow|box|label)\b/u.exec(shape.getAttribute("class") ?? "")?.[1] ?? "?"),
      )
      .join(" "),
  );

/** The `src` of a step's screenshot in the page. */
export const shownSource = (page: Page, ref: number): Promise<string> =>
  page.locator(`${step(ref)} figure.shot img`).evaluate((image) => image.getAttribute("src") ?? "");

/** The screenshots' `src` of a saved page, by step's index in the recording, wherever the page shows the step. */
export function sourcesOf(saved: string): string[] {
  const sources: string[] = [];
  for (const [, number = "", src = ""] of saved.matchAll(
    /<figure class="shot" id="shot-(\d+)">.*?<img\s+src="([^"]+)"/gsu,
  )) {
    sources[Number(number) - 1] = src;
  }
  return sources;
}

export const hex = (colour: string): number[] =>
  [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16));

/** The colour of a pixel of a screenshot, `[x, y]` in its pixels, decoded by the page. */
export const pixelOf = (page: Page, src: string, x: number, y: number): Promise<number[]> =>
  page.evaluate(
    async ([url, left, top]) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const drawing = canvas.getContext("2d");
      drawing?.drawImage(image, 0, 0);
      return [...(drawing?.getImageData(left, top, 1, 1).data ?? [])].slice(0, 3);
    },
    [src, x, y] as const,
  );

export const near = (pixel: readonly number[], rgb: readonly number[], by = 8): boolean =>
  pixel.length === 3 && pixel.every((value, at) => Math.abs(value - (rgb[at] ?? 0)) <= by);
