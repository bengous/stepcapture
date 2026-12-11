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

import { SessionSchema } from "../src/export/session.ts";
import { launch, popupDriver, readExport, startApp } from "./kit.ts";
import { coveredIn, inkIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";

const HAUT = "Haut-Secret-31";
const INTERNE = "Interne-Secret-42";
const CACHE = "Cache-Secret-66";
const LEFT_CHIPS = ["Puce-Clic-31", "Puce-Tab-32"];
const TYPED_CHIPS = ["Puce-Bouton-99", "Puce-Tapee-77", "Puce-Seconde-88"];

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
const { context, worker, port, profile } = await launch({
  headless: true,
  viewport: { width: 1280, height: 1100 },
});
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

/** Where the page draws the text of `selector`, or `part` of it, a little taller than its glyphs. */
function textBox(app: Page, selector: string, part = ""): Promise<Box | null> {
  return app.evaluate(
    ({ where, text }) => {
      const node = document.querySelector(where)?.firstChild;
      if (node === null || node === undefined) {
        return null;
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      const at = text === "" ? -1 : (node.textContent ?? "").indexOf(text);
      if (at >= 0) {
        range.setStart(node, at);
        range.setEnd(node, at + text.length);
      }
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x - 4, y: y - 4, width: width + 8, height: height + 8 };
    },
    { where: selector, text: part },
  );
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
  // The box scrolls once before the steps: its later scroll is told from where it stood, not from its start.
  await app.evaluate(() => {
    const zone = document.querySelector("#zone");
    if (zone !== null) {
      zone.scrollTop = 60;
    }
  });
  await Bun.sleep(700);

  // The page's step, the option chosen in the dropdown no role marks, then the click on the button: the widgets show
  // what was chosen before.
  await app.locator("#dd-papa").click();
  await stepsReach(2);
  // A field the page hides once left, showing its value in its text.
  await app.locator("#cache").fill(CACHE);
  // Chips typed in a field that is no combobox, which the page empties on Enter.
  // The first by the page's button, the others by Enter, which the page handles and prevents, as Angular Material's
  // chip input does: the field is emptied before the tester types again, then before they leave it.
  await app.locator("#saisie").click();
  await app.keyboard.type(TYPED_CHIPS[0] ?? "");
  await app.locator("#saisie-add").click();
  await app.locator("#saisie").click();
  for (const chip of TYPED_CHIPS.slice(1)) {
    await app.keyboard.type(chip);
    await app.keyboard.press("Enter");
  }
  // A chip left by a click on another field, and one left by Tab: neither field makes a step; between them, a field
  // the page writes in upper case as it is typed.
  await app.locator("#saisie2").click();
  await app.keyboard.type(LEFT_CHIPS[0] ?? "");
  await app.keyboard.press("Enter");
  await app.locator("#maj").click();
  await app.keyboard.type("Pampas");
  await app.locator("#saisie3").click();
  await app.keyboard.type(LEFT_CHIPS[1] ?? "");
  await app.keyboard.press("Enter");
  await app.keyboard.press("Tab");
  await app.keyboard.type("suite");
  await app.locator("#done").click();
  const shown = {
    single: await textBox(app, "#single-value"),
    chip: await textBox(app, "#chip-alpha"),
    mui: await textBox(app, "#mui-chip"),
    tom: await textBox(app, "#tom-chip"),
    ng: await textBox(app, "#ng-chip"),
    choices: await textBox(app, "#choices-value"),
    chosen: await textBox(app, "#dd-value"),
    hidden: await textBox(app, "#cache-echo", CACHE),
    typedByButton: await textBox(app, "#saisie-chip-1"),
    typedThenTyping: await textBox(app, "#saisie-chip-2"),
    typedThenLeft: await textBox(app, "#saisie-chip-3"),
    leftByClick: await textBox(app, "#saisie2-chip-1"),
    leftByTab: await textBox(app, "#saisie3-chip-1"),
  };
  const muted = await textBox(app, "#prose", "Ligne-Muette-55");
  const grass = await textBox(app, "#herbe", "Pamp");
  await stepsReach(9);
  await Bun.sleep(700);
  // Each field is left by a click on a button far below, in its scrolling box or in the page: the browser scrolls to
  // it, and the field's step is captured at once, maybe before the page is drawn scrolled.
  await app.evaluate(() => {
    document.querySelector("#zone")?.scrollIntoView({ block: "center" });
  });
  await Bun.sleep(700);
  await app.locator("#interne").fill(INTERNE);
  const interne = await app.locator("#interne").boundingBox();
  await app.locator("#zone-bas").click();
  await stepsReach(11);
  await Bun.sleep(700);
  await app.evaluate(() => {
    scrollTo(0, 0);
  });
  await Bun.sleep(700);
  await app.locator("#haut").fill(HAUT);
  const haut = await app.locator("#haut").boundingBox();
  await app.locator("#bas").click();
  await stepsReach(13);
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
  const bottom = image(
    steps.find((step) => step.kind === "click" && step.target?.description.name === "Tout en bas"),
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
      ["bottom", bottom],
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
    const chosenOrTyped = [CACHE, ...TYPED_CHIPS, ...LEFT_CHIPS, "Bureau-Papa-16"];
    const written = chosenOrTyped.filter(
      (value) =>
        zip.markdown.toLowerCase().includes(value.toLowerCase()) ||
        zip.json.toLowerCase().includes(value.toLowerCase()) ||
        zip.html.toLowerCase().includes(value.toLowerCase()),
    );
    check(
      `${how}: steps.md, steps.json and steps.html hold no value typed or chosen, a chip typed included`,
      written.length === 0,
      written.join(", "),
    );
    // The page's scrolling element scrolls the viewport: no box of the page moved there, and nothing is covered in the
    // empty band above the last card (whose shadow would read as cover).
    const stray = await coveredIn(app, bottom, { x: 0, y: 0, width: 1280, height: 900 });
    check(
      `${how}: a page scrolled down a long way gets no cover where it shows no field`,
      bottom !== null && stray === 0,
      `covered ${String(stray)}`,
    );
    const prefix = await inkIn(app, done, grass);
    check(
      `${how}: the prefixes of a value the page rewrites as it is typed are not remembered`,
      prefix > 0,
      `dark ${String(prefix)}`,
    );
    const readable = await inkIn(app, done, muted);
    check(
      `${how}: a line of a field that does not draw its text, which the tester did not type, stays readable in the page`,
      readable > 0,
      `dark ${String(readable)}`,
    );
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

// `masked` or `clear` runs that recording only: `scripts/e2e.ts` runs the two side by side, each in its own browser.
const only = process.argv[2];
try {
  if (only !== "clear") {
    await record(true);
  }
  if (only !== "masked") {
    await record(false);
  }
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
