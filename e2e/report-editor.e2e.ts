// The report as a page the person edits and saves: `steps.html` written by `sessionHtml`, the function the export
// calls, for the steps of `src/html-report/fixture.ts` with a screenshot each and the frame drawn over one of them,
// opened from the disk in Playwright's Chromium. The checks edit it through its controls, its keys and its index,
// undo and redo, save it, open the saved file and edit it again, read it with no script, and export it. Chrome's
// "Save as" window cannot be driven: the checks put a stand-in in its place, then take it away to save by download.
// Usage: bun e2e/report-editor.e2e.ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium } from "playwright";
import type { BrowserContext, Page } from "playwright";
import { z } from "zod";

import { framedFile, shotFile } from "../src/export/report.ts";
import { SESSION } from "../src/html-report/fixture.ts";
import { encodeHtml } from "../src/html-report/html.ts";
import { sessionHtml } from "../src/html-report/render.ts";
import { reportShot } from "../src/html-report/shot.ts";

const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

/** The step whose screenshot is the one as taken, with its element framed by the page. */
const FRAMED = 5;
const HIGHLIGHT = {
  seen: "visible" as const,
  box: { left: 200, top: 150, width: 300, height: 120 },
  point: { x: 350, y: 210 },
  viewport: { width: 1280, height: 800 },
};

const browser = await chromium.launch({ channel: "chromium", headless: true });
const folder = await mkdtemp(join(tmpdir(), "stepcapture-editor-"));

/** One screenshot per step: a page that says which. */
async function screenshots(): Promise<string[]> {
  const page = await browser.newPage({ viewport: HIGHLIGHT.viewport });
  const shots: string[] = [];
  for (const [at, step] of SESSION.steps.entries()) {
    await page.setContent(
      `<h1 style="font: 48px sans-serif">Step ${String(at + 1)}: ${step.kind}</h1>`,
    );
    shots.push(`data:image/png;base64,${(await page.screenshot()).toString("base64")}`);
  }
  await page.close();
  return shots;
}

const data = await screenshots();
const steps = SESSION.steps.map((step, at) =>
  at === FRAMED ? { ...step, highlight: HIGHLIGHT } : step,
);
const session = { ...SESSION, name: "Acheter un sac", steps };
const json = JSON.stringify({
  ...session,
  steps: steps.map((step, at) => ({
    ...step,
    shot: shotFile(at, "png"),
    framedShot: at === FRAMED ? framedFile(at, "png") : null,
  })),
});
const exported = join(folder, "steps.html");
await writeFile(
  exported,
  encodeHtml(
    sessionHtml({
      session,
      shots: data.map((url, at) =>
        reportShot(shotFile(at, "png"), url, at === FRAMED ? HIGHLIGHT : null),
      ),
      json,
      version: "9.9.9",
    }),
  ),
);

/** What a page asked of anything but its own file, and what it logged: both stay empty. */
interface Watched {
  readonly page: Page;
  readonly elsewhere: string[];
  readonly console: string[];
}

async function open(context: BrowserContext, file: string): Promise<Watched> {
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

/** The steps shown, by their number in the recording, in the order the page shows them. */
const order = (page: Page): Promise<string> =>
  page.$$eval("main.steps > article.step", (articles) =>
    articles.map((article) => Number(article.getAttribute("data-ref")) + 1).join(" "),
  );

const shown = (page: Page, selector: string): Promise<boolean> =>
  page.locator(selector).first().isVisible();

/** Whether a click on the frames' switch hides the frame, and a second shows it again. */
async function framesSwitch(page: Page): Promise<boolean> {
  const frame = page.locator("#step-6 .frame");
  const before = await frame.isVisible();
  await page.click(".frames-switch");
  const hidden = await frame.isHidden();
  await page.click(".frames-switch");
  return before && hidden && (await frame.isVisible());
}

/** A field clicked with the mouse and typed into, as a person does; it is left by the next click or key. */
async function type(page: Page, selector: string, text: string): Promise<void> {
  await page.locator(selector).click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(text);
}

/** A field typed into, then left with Tab. */
async function typeAndLeave(page: Page, selector: string, text: string): Promise<void> {
  await type(page, selector, text);
  await page.keyboard.press("Tab");
}

const allDecoded = (page: Page): Promise<boolean> =>
  page.evaluate(async () => {
    const images = [...document.images];
    for (const image of images) {
      image.loading = "eager";
    }
    // An image that does not decode is counted below, by its width.
    await Promise.all(images.map((image) => image.decode().catch(() => null)));
    return images.length > 0 && images.every((image) => image.naturalWidth > 0);
  });

// Chrome's "Save as" window, replaced: the first save asks for a file and each save writes the page into it.
const pickerStandIn = (): void => {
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
const savedPages = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { savedPages: string[] }).savedPages);
const pickerAsked = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { pickerAsked: () => number }).pickerAsked());

const withPicker = await browser.newContext({ acceptDownloads: true });
await withPicker.addInitScript(pickerStandIn);
const first = await open(withPicker, exported);
const { page } = first;

check(
  "the report opens with its toolbar, reading, and its screenshots decoded",
  (await shown(page, ".toolbar")) &&
    !(await shown(page, ".edit-bar")) &&
    (await order(page)) === "1 2 3 4 5 6 7" &&
    (await allDecoded(page)),
);
check(
  "it guesses the sign-in page as the setting, the actions after it, and the expected result",
  (await page.$$eval("main.steps > article.step", (articles) =>
    articles.map((article) => article.getAttribute("data-phase")).join(" "),
  )) === "given given given given when when then",
);

await page.click("[data-action=edit]");
check("Modifier shows each step's controls", await shown(page, "#step-6 .edit-bar"));

await page.click("#step-6 [data-action=phase][data-phase=then]");
check(
  "the first change of a step draws it again: its phase buttons say the phase chosen",
  (await page.locator("#step-6").getAttribute("data-phase")) === "then" &&
    (await page.locator("#step-6 [data-phase=then]").getAttribute("aria-pressed")) === "true" &&
    (await page.locator("#step-6 [data-phase=when]").getAttribute("aria-pressed")) === "false",
);

await type(page, "#step-6 .rename", "Ajouter le sac au panier");
await type(page, "#step-6 .comment-input", "Le badge doit passer à 1.");
await type(page, ".title-input", "Achat d'un sac à dos");
await type(page, ".summary-input", "Un client achète un sac.");
await page.click("#step-5 .rename");
check(
  "a click from one field to another, with the mouse, keeps what is typed in each",
  (await page.locator("#step-6 .rename").inputValue()) === "Ajouter le sac au panier" &&
    (await page.locator("#step-6 .comment-input").inputValue()) === "Le badge doit passer à 1." &&
    (await page.locator(".title-input").inputValue()) === "Achat d'un sac à dos" &&
    (await page.locator(".summary-input").inputValue()) === "Un client achète un sac." &&
    (await page.evaluate(() => document.activeElement?.closest("article")?.id)) === "step-5",
  await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120) ?? ""),
);
await type(page, "#step-5 .rename", "abc");
const typedThere = await page.locator("#step-5 .rename").inputValue();
for (const _ of typedThere) {
  await page.keyboard.press("Control+Z");
}
check(
  "Ctrl+Z inside a field is the field's own undo, and the step follows it",
  typedThere === "abc" &&
    (await page.locator("#step-5 .rename").inputValue()) === "" &&
    (await page.locator("#step-5 .headline.custom").count()) === 0 &&
    (await page.evaluate(() => document.activeElement?.matches("#step-5 .rename") === true)),
  `${typedThere} then ${await page.locator("#step-5 .rename").inputValue()}`,
);
check(
  "a step renamed, commented and given a phase shows so, and the index follows",
  (await page.locator("#step-6 .headline.custom").textContent()) === "Ajouter le sac au panier" &&
    (await page.locator("#step-6").getAttribute("data-phase")) === "then" &&
    (await page.locator("nav.index").textContent())?.includes("Ajouter le sac au panier") ===
      true &&
    (await page.title()).startsWith("Achat d'un sac à dos"),
);

await page.locator("#step-2 [data-action=remove]").focus();
await page.keyboard.press("Enter");
check(
  "a step removed leaves the list, is offered back in the index, and the steps after it are renumbered",
  (await order(page)) === "1 3 4 5 6 7" &&
    (await page.locator("#step-3 .number").textContent()) === "2" &&
    (await page.locator("nav.index [data-action=restore][data-ref='1']").count()) === 1,
);
const focusAfterRemoval = await page.evaluate(
  () => document.activeElement?.matches("#step-3 .number") === true,
);
await page.keyboard.press("Enter");
check(
  "a step removed by the keyboard gives the focus to the number of the step that takes its place, where Entrée removes nothing",
  focusAfterRemoval && (await order(page)) === "1 3 4 5 6 7",
  await order(page),
);
await page.click("[data-action=undo]");
const undone = await order(page);
await page.keyboard.press("Control+Shift+Z");
check(
  "Annuler puts it back and Ctrl+Maj+Z takes it out again",
  undone === "1 2 3 4 5 6 7" && (await order(page)) === "1 3 4 5 6 7",
  `${undone} then ${await order(page)}`,
);

await page.click("main.steps .insert [data-action=section][data-at='3']");
await typeAndLeave(page, "main.steps .section-input", "Boutique");
check(
  "a part's title is put between two steps and named",
  (await page.$$eval("main.steps > *", (nodes) =>
    nodes
      .filter((node) => node.matches("article.step, .section"))
      .map((node) => node.getAttribute("data-ref") ?? node.textContent.includes("Boutique"))
      .join(" "),
  )) === "0 2 3 true 4 5 6",
);

await page.click("#step-7 [data-action=up]");
check(
  "↑ moves a step above the one before it, and its screenshot's text says its new number",
  (await order(page)) === "1 3 4 5 7 6" &&
    (await page.locator("#step-7 figure.shot img").getAttribute("alt")) ===
      `Capture après l'étape ${(await page.locator("#step-7 .number").textContent()) ?? ""}` &&
    (await page.locator("#step-7 .number").textContent()) === "5",
  (await page.locator("#step-7 figure.shot img").getAttribute("alt")) ?? "",
);
await type(page, "#step-7 .comment-input", "Vu");
await page.keyboard.press("Alt+ArrowUp");
await page.keyboard.press("Alt+ArrowDown");
await page.keyboard.press("Alt+ArrowDown");
await page.keyboard.type(" deux fois");
check(
  "Alt+↑ and Alt+↓ while typing move the step, and the typing goes on in the same field",
  (await order(page)) === "1 3 4 5 6 7" &&
    (await page.evaluate(() => document.activeElement?.closest("article")?.id)) === "step-7" &&
    (await page.locator("#step-7 .comment-input").inputValue()) === "Vu deux fois",
  await order(page),
);
await page.keyboard.press("Control+A");
await page.keyboard.press("Delete");
await page
  .locator("nav.index li[data-kind=navigate]")
  .first()
  .dragTo(page.locator("nav.index li[data-kind=click]").first(), {
    targetPosition: { x: 5, y: 2 },
  });
check(
  "a step dragged in the index moves there",
  (await order(page)) === "3 1 4 5 6 7",
  await order(page),
);
await page.keyboard.press("Control+Z");
check("Ctrl+Z undoes the drag", (await order(page)) === "1 3 4 5 6 7", await order(page));
// A screen tall enough to show the two steps, whose screenshots make them tall.
await page.setViewportSize({ width: 1280, height: 2400 });
await page.locator("#step-6").scrollIntoViewIfNeeded();
await page.locator("#step-7 .handle").dragTo(page.locator("#step-6"), {
  targetPosition: { x: 40, y: 10 },
});
check(
  "a step dragged by its handle lands above the step it is dropped on",
  (await order(page)) === "1 3 4 5 7 6",
  await order(page),
);
await page.keyboard.press("Control+Z");
await page.setViewportSize({ width: 1280, height: 720 });

// Printing, as the PDF export does, from Modifier: the page prints as it reads.
await page.evaluate(() => {
  window.addEventListener("beforeprint", () => {
    document.documentElement.dataset["printedEditing"] = String(
      document.body.classList.contains("editing"),
    );
  });
});
await page.pdf();
check(
  "printed from Modifier, the page prints as it reads, and is edited again after",
  (await page.locator("html").getAttribute("data-printed-editing")) === "false" &&
    (await page.locator("body.editing").count()) === 1,
  String(await page.locator("html").getAttribute("data-printed-editing")),
);

await page.click("summary:has-text('Exporter')");
await page.click(".cover .when");
check("the Exporter menu closes at a click outside it", !(await shown(page, ".menu-list")));

check(
  "the framed step keeps its frame over its screenshot after it is drawn again, and the switch hides and shows it",
  (await page.locator("#step-6 .frame").count()) === 1 && (await framesSwitch(page)),
);
check(
  "nothing was asked of the network, and nothing logged",
  first.elsewhere.length === 0 && first.console.length === 0,
  [...first.elsewhere, ...first.console].join("\n"),
);

// Saving.
check("the page says it has changes to save", await shown(page, ".status.unsaved"));
await page.click("[data-action=save]");
await page.waitForFunction(
  () => (window as unknown as { savedPages: string[] }).savedPages.length === 1,
);
await page.keyboard.press("Control+S");
await page.waitForFunction(
  () => (window as unknown as { savedPages: string[] }).savedPages.length === 2,
);
check(
  "Enregistrer asks where once, then writes that same file",
  (await pickerAsked(page)) === 1 && !(await shown(page, ".status.unsaved")),
);
await page.click("[data-action=save-as]");
await page.waitForFunction(
  () => (window as unknown as { savedPages: string[] }).savedPages.length === 3,
);
check("Enregistrer sous asks again", (await pickerAsked(page)) === 2);

const savedFile = join(folder, "saved.html");
await writeFile(savedFile, (await savedPages(page)).at(-1) ?? "");

// Closing a page with a letter typed and not saved: the browser asks first.
const leaving = await open(withPicker, savedFile);
await leaving.page.click("[data-action=edit]");
await type(leaving.page, ".summary-input", "x");
const asked = leaving.page.waitForEvent("dialog");
await leaving.page.close({ runBeforeUnload: true });
const dialog = await asked;
check(
  "closing the page with a letter typed and not saved asks first",
  dialog.type() === "beforeunload",
  dialog.type(),
);
await dialog.dismiss();
check("the page stays open when the person stays", !leaving.page.isClosed());
await leaving.page.close();

const reopened = await open(withPicker, savedFile);
const again = reopened.page;
check(
  "the saved file opens with the person's order, titles, comment, part, phase and frame",
  (await order(again)) === "1 3 4 5 6 7" &&
    (await again.locator("#step-6 .headline.custom").textContent()) ===
      "Ajouter le sac au panier" &&
    (await again.locator("#step-6 aside.comment").textContent())?.includes(
      "Le badge doit passer à 1.",
    ) === true &&
    (await again.locator("main.steps .section-title").textContent()) === "Boutique" &&
    (await again.locator("#step-6").getAttribute("data-phase")) === "then" &&
    (await again.locator("h1").textContent()) === "Achat d'un sac à dos" &&
    (await again.locator("#step-6 .frame").count()) === 1 &&
    (await framesSwitch(again)) &&
    (await allDecoded(again)),
);
await again.click("[data-action=edit]");
await again.click("nav.index [data-action=restore][data-ref='1']");
await again.click("#step-7 [data-action=up]");
await type(again, "#step-1 .comment-input", "Ouvre la page de connexion.");
// Saved by the keyboard from inside the field: what it holds is in the file.
await again.keyboard.press("Control+S");
await again.waitForFunction(
  () => (window as unknown as { savedPages: string[] }).savedPages.length === 1,
);
const savedTwiceText = (await savedPages(again)).at(0) ?? "";
const savedTwice = join(folder, "saved-twice.html");
await writeFile(savedTwice, savedTwiceText);
const third = await open(withPicker, savedTwice);
check(
  "the saved file edits and saves again without the extension, with the text typed before Ctrl+S",
  (await order(third.page)) === "1 2 3 4 5 7 6" &&
    savedTwiceText.includes('id="stepcapture-story"') &&
    (await third.page.locator("#step-1 aside.comment").textContent())?.includes(
      "Ouvre la page de connexion.",
    ) === true,
  await order(third.page),
);
check(
  "the saved files run their script and ask nothing of the network",
  [reopened, third].every((one) => one.elsewhere.length === 0 && one.console.length === 0),
  [...reopened.elsewhere, ...reopened.console, ...third.elsewhere, ...third.console].join("\n"),
);

// Reading without the script: the page as it is, with nothing of the editing.
const noScript = await browser.newContext({ javaScriptEnabled: false });
const still = await open(noScript, savedFile);
check(
  "with no script, the saved file reads as the person shaped it, with no toolbar and no controls",
  !(await shown(still.page, ".toolbar")) &&
    !(await shown(still.page, ".edit-bar")) &&
    (await order(still.page)) === "1 3 4 5 6 7" &&
    (await still.page.locator("#step-6 .headline.custom").isVisible()),
);
await noScript.close();

// Exports.
async function exportFile(from: Page, kind: string): Promise<string> {
  await from.click(".toolbar .menu summary");
  const [download] = await Promise.all([
    from.waitForEvent("download"),
    from.click(`[data-export=${kind}]`),
  ]);
  return Bun.file((await download.path()) ?? "").text();
}
const markdown = await exportFile(page, "markdown");
check(
  "the Markdown export follows the person's order, parts, titles and phases",
  markdown.startsWith("# Scenario: Achat d'un sac à dos") &&
    markdown.includes("## Part: Boutique") &&
    /^## Step \d+: Ajouter le sac au panier\n\n- recorded as: /mu.test(markdown) &&
    markdown.includes("Set aside by the person, not part of the scenario: recorded steps 2."),
  markdown.slice(0, 600),
);
const exportedJson = z
  .object({
    name: z.string(),
    steps: z.array(z.object({ recordedIndex: z.number(), phase: z.string() })),
    removedSteps: z.array(z.object({ recordedIndex: z.number() })),
  })
  .parse(JSON.parse(await exportFile(page, "json")));
check(
  "the JSON export holds the steps in the person's order with their phases, and those set aside",
  exportedJson.name === "Achat d'un sac à dos" &&
    exportedJson.steps.map((step) => step.recordedIndex).join(" ") === "1 3 4 5 6 7" &&
    exportedJson.steps.map((step) => step.phase).join(" ") === "given given given when then then" &&
    exportedJson.removedSteps.map((step) => step.recordedIndex).join(" ") === "2",
  JSON.stringify(exportedJson.steps.map((step) => [step.recordedIndex, step.phase])),
);

// Saving where the browser has no "Save as" window: a download, which opens and edits again.
const withoutPicker = await browser.newContext({ acceptDownloads: true });
await withoutPicker.addInitScript(() => {
  Reflect.deleteProperty(window, "showSaveFilePicker");
});
const plain = await open(withoutPicker, exported);
await plain.page.click("[data-action=edit]");
await type(plain.page, "#step-1 .rename", "Ouvrir la boutique");
const [download] = await Promise.all([
  plain.page.waitForEvent("download"),
  plain.page.keyboard.press("Control+S"),
]);
const downloadedFile = join(folder, "downloaded.html");
await download.saveAs(downloadedFile);
const fromDownload = await open(withoutPicker, downloadedFile);
check(
  "without a Save as window, Enregistrer downloads the page, named after the scenario, which opens edited",
  download.suggestedFilename() === "2026-12-02_09-00-00_acheter-un-sac.html" &&
    (await fromDownload.page.locator("#step-1 .headline.custom").textContent()) ===
      "Ouvrir la boutique" &&
    fromDownload.console.length === 0,
  download.suggestedFilename(),
);

await browser.close();
await rm(folder, { recursive: true, force: true });
if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
}
process.exit(failures.length > 0 ? 1 : 0);
