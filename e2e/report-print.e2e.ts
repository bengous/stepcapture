// The report printed, as its PDF export does: `steps.html` written by `sessionHtml` for the steps of
// `src/html-report/fixture.ts`, a screenshot each and a part's title before each step, printed by Chromium on A4.
// The checks read the PDF's outline, which says on which page each heading lands, and its tagged figures, which say
// on which page each screenshot lands: a part's title prints on the page of the step after it, and a step's heading
// on the page of its screenshot.
// Usage: bun e2e/report-print.e2e.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium } from "playwright";

import { SESSION } from "../src/html-report/fixture.ts";
import { checks, open, writeReport } from "./report-page.ts";

const { check, finish } = checks();

const VIEW = { width: 1280, height: 800 };
const NAME = "Imprimer";
const PART = "Partie";

const browser = await chromium.launch({ channel: "chromium", headless: true });
const folder = await mkdtemp(join(tmpdir(), "stepcapture-print-"));

/** One screenshot per step, as tall as a real one: a page that says which. */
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

/** A text of the PDF: a literal `(…)`, or UTF-16 in hex `<FEFF…>`. */
function pdfText(written: string): string {
  return written.startsWith("<")
    ? Buffer.from(written.slice(5, -1), "hex").swap16().toString("utf16le")
    : written.slice(1, -1);
}

/**
 * Where a printed PDF puts its headings (its outline, in the page's order) and its screenshots (its tagged figures,
 * named by their `alt`), each with the object number of its page. Chromium writes both uncompressed.
 */
function printed(pdf: Buffer): {
  headings: { title: string; page: string }[];
  figures: { alt: string; page: string }[];
} {
  const text = pdf.toString("latin1");
  const written = String.raw`(\([^)]*\)|<FEFF[0-9A-F]*>)`;
  return {
    headings: [
      ...text.matchAll(new RegExp(String.raw`/Title ${written}\n/Dest \[(\d+) 0 R`, "gu")),
    ].map((found) => ({ title: pdfText(found[1] ?? ""), page: found[2] ?? "" })),
    figures: [
      ...text.matchAll(
        new RegExp(String.raw`/S /Figure\n/Alt ${written}\n/P \d+ 0 R\n/Pg (\d+) 0 R`, "gu"),
      ),
    ].map((found) => ({ alt: pdfText(found[1] ?? ""), page: found[2] ?? "" })),
  };
}

const exported = join(folder, "steps.html");
await writeReport(exported, { ...SESSION, name: NAME }, await screenshots());

const context = await browser.newContext({ viewport: VIEW });
const { page, elsewhere, console: logged } = await open(context, exported);
// A part's title before each step that reads with a heading (a page reached by a click reads as a line of the step
// before), from the last place to the first, so that each place keeps its number.
const headed = await Promise.all(
  (await page.locator("main.steps > article.step:has(h2.headline:visible)").all()).map(
    async (article) => Number(await article.getAttribute("data-ref")),
  ),
);
await page.click("[data-action=edit]");
for (const at of headed.toReversed()) {
  await page.click(`[data-action=section][data-at="${String(at)}"]`);
  await page.keyboard.type(`${PART} ${String(at + 1)}`);
}
await page.click("[data-action=read]");

const pdf = await page.pdf({
  format: "A4",
  margin: { top: "0.4in", bottom: "0.4in", left: "0.4in", right: "0.4in" },
  outline: true,
  tagged: true,
});
const { headings, figures } = printed(pdf);
const parts = headings.filter((heading) => heading.title.startsWith(`${PART} `));
const steps = headings.filter(
  (heading) => !heading.title.startsWith(`${PART} `) && heading.title !== NAME,
);
const detail = JSON.stringify({ headings, figures });

check(
  "the PDF names a heading for each part's title and each step, and a figure for each screenshot",
  parts.length === headed.length && steps.length > 1 && steps.length === figures.length,
  detail,
);
check(
  "a part's title prints on the page of the step after it, never alone at the foot of a page",
  parts.length > 0 &&
    parts.every((part) => headings[headings.indexOf(part) + 1]?.page === part.page),
  detail,
);
check(
  "a step's heading prints on the page of its screenshot",
  steps.length > 0 && steps.every((heading, at) => figures[at]?.page === heading.page),
  detail,
);
check(
  "nothing was asked of the network, and nothing logged",
  elsewhere.length === 0 && logged.length === 0,
  [...elsewhere, ...logged].join("\n"),
);

await browser.close();
await rm(folder, { recursive: true, force: true });
finish();
