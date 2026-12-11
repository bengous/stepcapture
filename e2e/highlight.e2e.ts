// The frame around each step's element on its screenshot, on the kit's `/highlight` page: a small button framed with no
// ring, a large canvas framed with a ring where the click landed, a button the page replaces by a new node framed as
// the new one but not when replaced by a much smaller one or by an element of another kind, a button that scrolls the
// page framed where it is at the capture, a button that removes itself not framed, a button a layer then covers framed
// dashed. Exported with the clean images kept (the default), then with the framed image only; each image is read in
// the zip, `steps.html` and `steps.json` with it. In Playwright's Chromium with the unpacked extension.
// Usage: bun e2e/highlight.e2e.ts (after bun run build)
import { rm } from "node:fs/promises";

import type { Page } from "playwright";
import { z } from "zod";

import { SessionSchema } from "../src/export/session.ts";
import type { Highlight, Session } from "../src/export/session.ts";
import { DEFAULT_SETTINGS } from "../src/settings/defaults.ts";
import { PAGE } from "../src/theme/palette.ts";
import { exportMismatch, launch, popupDriver, readExport, rgbOf, startApp } from "./kit.ts";
import type { ExportZip } from "./kit.ts";
import { colourIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";

const SCROLLED_PX = 200;
const YELLOW = rgbOf(PAGE.highlight) as [number, number, number];

const { server, origin } = startApp();
const { context, worker, port, profile } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

async function session(): Promise<Session | null> {
  const stored: unknown = await worker.evaluate(
    async () => (await chrome.storage.local.get("session"))["session"] ?? null,
  );
  return SessionSchema.nullable().parse(stored);
}

/** The recording once no step has arrived for a while: each step waits for its screenshot. */
async function settled(): Promise<Session | null> {
  let count = -1;
  for (let quiet = 0; quiet < 3;) {
    await Bun.sleep(600);
    const now = (await session())?.steps.length ?? 0;
    quiet = now === count ? quiet + 1 : 0;
    count = now;
  }
  return session();
}

const downloaded = (): Promise<{ filename: string; state: string }[]> =>
  worker.evaluate(async () =>
    (await chrome.downloads.search({ orderBy: ["-startTime"] })).map(({ filename, state }) => ({
      filename,
      state,
    })),
  );

/** The path of a new export, once it has ended, exported from a popup opened over `page`. */
async function exported(page: Page): Promise<string> {
  const before = (await downloaded()).length;
  await page.bringToFront();
  await popup.open();
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  await popup.click("#export");
  await popup.waitText("#exported", (text) => text.startsWith("Exporté"), 60);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const items = await downloaded();
    const [newest] = items;
    if (items.length > before && newest?.state === "complete") {
      return newest.filename;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export did not end.");
}

const ExportedSteps = z.object({
  steps: z.array(
    z.object({
      shot: z.string().nullable(),
      framedShot: z.string().nullable(),
      highlight: z.object({ seen: z.string() }).nullable(),
    }),
  ),
});

const seen = (highlight: Highlight | null | undefined): string => highlight?.seen ?? "none";

const dataUrlOf = (zip: ExportZip, file: string | null): string | null => {
  const bytes = file === null ? undefined : zip.entries.get(file);
  return bytes === undefined
    ? null
    : `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
};

/** A band just around `box`, where the frame is drawn: the frame stands a few pixels outside the element. */
const around = (box: Box): Box => ({
  x: box.x - 10,
  y: box.y - 10,
  width: box.width + 20,
  height: box.height + 20,
});

/** A square of `side` pixels centred on a point. */
const square = (x: number, y: number, side: number): Box => ({
  x: x - side / 2,
  y: y - side / 2,
  width: side,
  height: side,
});

try {
  const app = await context.newPage();
  await app.goto(`${origin}/highlight`);
  await app.bringToFront();
  await popup.open();
  await popup.start("Surlignage");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();

  // Each step alone, its screenshot taken before the next.
  const send = await app.locator("#send").boundingBox();
  await app.locator("#send").click();
  await settled();
  const map = await app.locator("#map").boundingBox();
  await app.locator("#map").click({ position: { x: 330, y: 60 } });
  await settled();
  await app.locator("#add").click();
  await settled();
  const added = await app.locator("#added").boundingBox();
  await app.locator("#shrink").click();
  await settled();
  await app.locator("#swap").click();
  await settled();
  await app.locator("#down").scrollIntoViewIfNeeded();
  const down = await app.locator("#down").boundingBox();
  await app.locator("#down").click();
  await settled();
  const scrolled = await app.locator("#down").boundingBox();
  await app.locator("#remove").click();
  await settled();
  const open = await app.locator("#open").boundingBox();
  await app.locator("#open").click();
  const recorded = (await settled())?.steps ?? [];
  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));

  const [, mapStep, addStep, , , downStep, removeStep] = recorded.slice(1);
  const highlights = recorded.map(({ highlight }) => highlight);
  check(
    "each step says where its element was as its screenshot was taken: seen, gone or covered",
    recorded.map(({ kind }) => kind).join(" ") ===
      "navigate click click click click click click click click" &&
      highlights.map((highlight) => seen(highlight)).join(" ") ===
        "none visible visible visible gone gone visible gone covered",
    highlights.map((highlight) => seen(highlight)).join(" "),
  );
  const addBox = addStep?.highlight?.box ?? null;
  check(
    "a button the page replaced by a new node after its click is framed as the new one",
    added !== null &&
      addBox !== null &&
      Math.abs(addBox.left - added.x) < 2 &&
      Math.abs(addBox.top - added.y) < 2 &&
      Math.abs(addBox.width - added.width) < 2,
    JSON.stringify({ added, addBox }),
  );
  check(
    "a button replaced by a much smaller one, or by an element of another kind, is not framed as it",
    highlights[4]?.seen === "gone" && highlights[5]?.seen === "gone",
    `${seen(highlights[4])} ${seen(highlights[5])}`,
  );
  const downBox = downStep?.highlight?.box ?? null;
  check(
    "a button that scrolled the page is placed where the screenshot shows it, not where it was clicked",
    down !== null &&
      scrolled !== null &&
      downBox !== null &&
      Math.abs(scrolled.y - (down.y - SCROLLED_PX)) < 2 &&
      Math.abs(downBox.top - scrolled.y) < 2 &&
      Math.abs(downBox.left - scrolled.x) < 2,
    JSON.stringify({ down, scrolled, downBox }),
  );
  check(
    "the click's point is kept, inside the element",
    map !== null &&
      Math.abs((mapStep?.highlight?.point?.x ?? 0) - (map.x + 330)) < 2 &&
      Math.abs((mapStep?.highlight?.point?.y ?? 0) - (map.y + 60)) < 2,
    JSON.stringify(mapStep?.highlight),
  );

  // The default: each screenshot as taken, and a copy with the element framed beside it.
  const both = await readExport(await exported(app));
  const bothJson = ExportedSteps.parse(JSON.parse(both.json));
  const files = bothJson.steps.map(({ shot, framedShot }) => [shot, framedShot] as const);
  check(
    "the zip holds a framed copy beside each screenshot whose element shows, and steps.json names both",
    files.map(([, framed]) => framed ?? "-").join(" ") ===
      "- step-02-framed.png step-03-framed.png step-04-framed.png - - step-07-framed.png - step-09-framed.png" &&
      exportMismatch(both) === "",
    `${JSON.stringify(files)} ${exportMismatch(both)}`,
  );
  const clean = (index: number): string | null => dataUrlOf(both, files[index]?.[0] ?? null);
  const framed = (index: number): string | null => dataUrlOf(both, files[index]?.[1] ?? null);
  const yellow = (url: string | null, box: Box | null): Promise<number> =>
    colourIn(app, url, box, YELLOW);
  const sendFramed = await yellow(framed(1), send === null ? null : around(send));
  const sendClean = await yellow(clean(1), send === null ? null : around(send));
  const sendInside = await yellow(framed(1), send);
  check(
    "the framed copy draws the yellow frame around the element, the screenshot as taken has none",
    sendFramed > 100 && sendClean === 0,
    `framed ${String(sendFramed)}, as taken ${String(sendClean)}`,
  );
  const ring = map === null ? -1 : await yellow(framed(2), square(map.x + 330, map.y + 60, 26));
  check(
    "a large element has a ring where the click landed, a small one none over itself",
    ring > 20 && sendInside === 0,
    `ring ${String(ring)}, inside the small button ${String(sendInside)}`,
  );
  const atCapture = await yellow(framed(6), scrolled === null ? null : around(scrolled));
  const atClick = await yellow(framed(6), down === null ? null : around(down));
  check(
    "the frame of the button that scrolled the page is where the screenshot shows the button",
    atCapture > 100 && atClick === 0,
    `where it shows ${String(atCapture)}, where it was clicked ${String(atClick)}`,
  );
  const covered = await yellow(framed(8), open === null ? null : around(open));
  check(
    "a covered element is still framed, dashed, over the layer that covers it",
    covered > 30 && covered < sendFramed,
    `covered ${String(covered)}, seen ${String(sendFramed)}`,
  );
  check(
    "steps.html draws the frames over the screenshots as taken, with a switch, and says why one has none",
    (both.html.match(/class="frame[ "]/gu) ?? []).length === 5 &&
      (both.html.match(/class="ring"/gu) ?? []).length === 1 &&
      both.html.includes('id="frames"') &&
      both.html.includes("Cadre en pointillé") &&
      both.html.includes("Pas de cadre : l&#39;élément n&#39;était plus à l&#39;écran"),
    both.html.slice(both.html.indexOf("<main"), both.html.indexOf("<main") + 400),
  );
  check(
    "steps.md cites the framed copy, names the screenshot as taken, and says where the element is",
    both.markdown.includes(
      "- screenshot, the element framed: ![step 2](step-02-framed.png) (as taken: step-02.png)",
    ) &&
      both.markdown.includes("- element on the screenshot: not shown") &&
      both.markdown.includes(", covered by another element"),
    both.markdown.slice(0, 1500),
  );
  const inZip = [...both.entries.values()].reduce((total, bytes) => total + bytes.length, 0);
  const zipped = Bun.file(both.path).size;
  const report = both.entries.get("steps.html")?.length ?? 0;
  check(
    "the zip deflates steps.html, which holds the screenshots again in base64: it weighs less than its files",
    zipped < inZip - report / 8,
    `zip ${String(zipped)} bytes, files ${String(inZip)}, steps.html ${String(report)}`,
  );
  // The framed copy is written by `png.ts`, near its screenshot's weight; Chromium's canvas would write it twice
  // as heavy or more.
  const weights = files.flatMap(([shot, copy]) =>
    copy === null
      ? []
      : [[both.entries.get(shot ?? "")?.length ?? 0, both.entries.get(copy)?.length ?? 0]],
  );
  check(
    "each framed copy weighs at most half as much again as its screenshot as taken",
    weights.length > 0 && weights.every(([taken = 0, copy = 0]) => copy <= taken * 1.5),
    JSON.stringify(weights),
  );
  check(
    "the step removed has no framed copy, and keeps its screenshot",
    removeStep?.shot !== null && files[7]?.[0] === "step-08.png" && files[7]?.[1] === null,
    JSON.stringify(files[7]),
  );

  // The framed image only.
  await worker.evaluate(async (defaults) => {
    await chrome.storage.local.set({ settings: { ...defaults, cleanShots: false } });
  }, DEFAULT_SETTINGS);
  const only = await readExport(await exported(app));
  const onlyJson = ExportedSteps.parse(JSON.parse(only.json));
  const onlyYellow = await yellow(
    dataUrlOf(only, onlyJson.steps[1]?.shot ?? null),
    send === null ? null : around(send),
  );
  check(
    "with the clean screenshots off, each step has one image, framed, which steps.json names twice",
    ![...only.entries.keys()].some((name) => name.includes("-framed.")) &&
      onlyJson.steps.every(({ shot, framedShot }) => framedShot === null || framedShot === shot) &&
      onlyJson.steps[1]?.framedShot === "step-02.png" &&
      onlyYellow > 100 &&
      exportMismatch(only) === "",
    `${[...only.entries.keys()].join(", ")} yellow ${String(onlyYellow)} ${exportMismatch(only)}`,
  );
  const onlyImage = dataUrlOf(only, onlyJson.steps[1]?.shot ?? null);
  check(
    "steps.html then shows the framed images, with no frame of its own and no switch",
    !/class="frame[ "]/u.test(only.html) &&
      !only.html.includes('id="frames"') &&
      only.html.includes("Cadre en pointillé") &&
      onlyImage !== null &&
      only.html.includes(onlyImage),
  );
} catch (error) {
  check(
    "the run ends",
    false,
    error instanceof Error ? (error.stack ?? error.message) : String(error),
  );
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.log(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
