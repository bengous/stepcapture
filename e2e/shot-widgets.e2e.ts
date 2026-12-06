// The mask reaches what a custom widget shows beside its field, and a field scrolled away an instant before the
// capture. On the kit's `/widgets` page: a select made of an empty combobox field over the chosen option, drawn in a
// sibling, as react-select draws it; a tags input whose chips stand beside its field; one whose outline is drawn by a
// hidden fieldset and legend, as MUI's outlined field is; one whose chip holds an × link, as Tom Select's does; one
// whose own label sits in the box around its chips, as Angular Material's does; a
// listbox that opens a list and shows the option chosen (Choices); a dropdown no role marks, whose option the tester
// clicks and which shows it in a plain element; then a field left by a click on a button far below in a scrolling box,
// and one in the page, which the browser scrolls to just before the field's step is captured, so that its screenshot
// may still show the page as it was. Recorded masked and not masked, in Playwright's Chromium with the unpacked
// extension, exported through the popup and the zip read from disk.
// Usage: bun e2e/shot-widgets.e2e.ts (after bun run build). `STEPCAPTURE_SHOTS=<folder>` keeps the screenshots read.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Page } from "playwright";
import { z } from "zod";

import { SessionSchema } from "../src/session.ts";
import { launch, popupDriver, readExport, startApp } from "./kit.ts";
import { coveredIn, inkIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";

const HAUT = "Haut-Secret-31";
const INTERNE = "Interne-Secret-42";

const ExportedSteps = z.object({
  steps: z.array(
    z.object({
      kind: z.string(),
      shot: z.string().nullable(),
      target: z.object({ description: z.object({ name: z.string() }) }).nullable(),
    }),
  ),
});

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

async function stepCount(): Promise<number> {
  const stored: unknown = await worker.evaluate(async () => {
    const { session } = await chrome.storage.local.get("session");
    return session ?? null;
  });
  return SessionSchema.nullable().parse(stored)?.steps.length ?? 0;
}

/** Waits until the recording holds `count` steps, so that the page does not move on before their screenshots. */
async function stepsReach(count: number): Promise<void> {
  for (let attempt = 0; attempt < 100 && (await stepCount()) < count; attempt += 1) {
    await Bun.sleep(200);
  }
}

async function lastDownload(): Promise<
  { id: number; filename: string; state: string } | undefined
> {
  const [last] = await worker.evaluate(async () =>
    (await chrome.downloads.search({ orderBy: ["-startTime"], limit: 1 })).map(
      ({ id, filename, state }) => ({ id, filename, state }),
    ),
  );
  return last;
}

async function exported(before: number | undefined): Promise<string> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const last = await lastDownload();
    if (last !== undefined && last.id !== before && last.state === "complete") {
      return last.filename;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export download did not complete.");
}

/** Where the page draws the text of `selector`, a little taller than its glyphs. */
function textBox(app: Page, selector: string): Promise<Box | null> {
  return app.evaluate((where) => {
    const node = document.querySelector(where)?.firstChild;
    if (node === null || node === undefined) {
      return null;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x: x - 4, y: y - 4, width: width + 8, height: height + 8 };
  }, selector);
}

async function record(maskValues: boolean): Promise<void> {
  const how = maskValues ? "masked" : "not masked";
  const app = await context.newPage();
  await app.goto(`${origin}/widgets`);
  await app.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = ${String(maskValues)}, 1`);
  await popup.start(`Choix ${how}`);
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await stepsReach(1);

  // The page's step, the option chosen in the dropdown no role marks, then the click on the button: the widgets show
  // what was chosen before.
  await app.locator("#dd-papa").click();
  await stepsReach(2);
  await app.locator("#done").click();
  const shown = {
    single: await textBox(app, "#single-value"),
    chip: await textBox(app, "#chip-alpha"),
    mui: await textBox(app, "#mui-chip"),
    tom: await textBox(app, "#tom-chip"),
    ng: await textBox(app, "#ng-chip"),
    choices: await textBox(app, "#choices-value"),
    chosen: await textBox(app, "#dd-value"),
  };
  await stepsReach(3);
  await Bun.sleep(700);
  // Each field is left by a click on a button far below, in its scrolling box or in the page: the browser scrolls to
  // it, and the field's step is captured at once, maybe before the page is drawn scrolled.
  await app.locator("#interne").fill(INTERNE);
  const interne = await app.locator("#interne").boundingBox();
  await app.locator("#zone-bas").click();
  await stepsReach(5);
  await Bun.sleep(700);
  await app.evaluate(() => {
    scrollTo(0, 0);
  });
  await Bun.sleep(700);
  await app.locator("#haut").fill(HAUT);
  const haut = await app.locator("#haut").boundingBox();
  await app.locator("#bas").click();
  await stepsReach(7);
  await Bun.sleep(1500);

  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const before = (await lastDownload())?.id;
  await popup.click("#export");
  const zipPath = await exported(before);
  const zip = await readExport(zipPath);
  const steps = ExportedSteps.parse(JSON.parse(zip.json)).steps;
  const image = (step: (typeof steps)[number] | undefined): string | null => {
    const data = step?.shot === null || step === undefined ? undefined : zip.entries.get(step.shot);
    return data === undefined
      ? null
      : `data:image/png;base64,${Buffer.from(data).toString("base64")}`;
  };
  const done = image(
    steps.find((step) => step.kind === "click" && step.target?.description.name === "Terminer"),
  );
  const left = image(
    steps.find((step) => step.kind === "fill" && step.target?.description.name === "Plus bas"),
  );
  const inner = image(
    steps.find((step) => step.kind === "fill" && step.target?.description.name === "Interne"),
  );
  const kept = process.env["STEPCAPTURE_SHOTS"];
  if (kept !== undefined && kept !== "") {
    await mkdir(kept, { recursive: true });
    for (const [label, data] of [
      ["done", done],
      ["left", left],
      ["inner", inner],
    ] as const) {
      if (data !== null) {
        await writeFile(
          join(kept, `widgets-${maskValues ? "on" : "off"}-${label}.png`),
          Buffer.from(data.slice(data.indexOf(",") + 1), "base64"),
        );
      }
    }
  }
  check(
    `${how}: the export holds the three screenshots`,
    done !== null && left !== null && inner !== null,
  );

  const ink: Record<string, number> = {};
  const cover: Record<string, number> = {};
  for (const [name, box] of Object.entries(shown)) {
    ink[name] = await inkIn(app, done, box);
    cover[name] = await coveredIn(app, done, box);
  }
  check(
    `${how}: the options chosen and the chips ${maskValues ? "are covered" : "show"} in the screenshot`,
    Object.keys(shown).every((name) =>
      maskValues ? ink[name] === 0 && (cover[name] ?? 0) > 0 : (ink[name] ?? 0) > 0,
    ),
    `dark ${JSON.stringify(ink)}, covered ${JSON.stringify(cover)}`,
  );
  if (maskValues) {
    // Drawn before the scroll, the field is covered where it was; drawn after, it is out of the image.
    for (const [where, shot, box] of [
      ["the page", left, haut],
      ["a scrolling box", inner, interne],
    ] as const) {
      const dark = await inkIn(app, shot, box);
      check(
        `${how}: a field ${where} scrolled away as it was left shows no value in its step's screenshot`,
        dark === 0,
        `dark ${String(dark)}, covered ${String(await coveredIn(app, shot, box))}`,
      );
    }
  }
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await app.close();
}

try {
  await record(true);
  await record(false);
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
