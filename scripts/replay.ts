// Replays an export, its zip or the steps.json extracted from it, in Playwright's Chromium and says, step by step,
// whether each recorded target is found again by its XPath candidates. Exits 1 when a step is lost or fails, 2 on a
// wrong command line.
// Usage: bun run replay <export.zip | steps.json> [--base-url <origin>] [--timeout <ms>] [--headed]
import { parseArgs } from "node:util";

import { chromium } from "playwright";
import { z } from "zod";

import { StepDraftSchema } from "../src/export/session.ts";
import type { StepDraft } from "../src/export/session.ts";
import { exportedJson } from "./read-zip.ts";
import { errorText, navigate, replayElement } from "./replay-step.ts";
import type { Line, Outcome, Replay, Skip } from "./replay-step.ts";

// The export holds each step as recorded plus its image name, which `SessionSchema` does not accept (it expects a
// storage key): the steps are read with the draft schema, which drops the fields it does not name.
const ExportSchema = z.object({ name: z.string(), steps: z.array(StepDraftSchema) });

const DEFAULT_TIMEOUT_MS = 5000;
const USAGE =
  "Usage: bun run replay <export.zip | steps.json> [--base-url <origin>] [--timeout <ms>] [--headed]";

const MARK: Readonly<Record<Outcome, string>> = {
  replayed: "✓",
  fragile: "!",
  loaded: "!",
  lost: "✗",
  failed: "✗",
};

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(2);
}

/** Moves a URL of the recorded application to `base`; a URL on any other host is kept as recorded. */
function rebaser(appOrigin: string | null, base: string | undefined): (url: string) => string {
  return (url) => {
    const recorded = new URL(url);
    if (base === undefined || recorded.origin !== appOrigin) {
      return url;
    }
    return new URL(`${recorded.pathname}${recorded.search}${recorded.hash}`, base).href;
  };
}

function label(step: StepDraft): string {
  if (step.target === null) {
    const { pathname, search } = new URL(step.url);
    return `navigate ${pathname}${search}`;
  }
  const { role, tag, name } = step.target.description;
  return `${step.kind} ${role === "" ? tag : role}${name === "" ? "" : ` "${name}"`}`;
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? "" : "s"}`;
}

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    "base-url": { type: "string" },
    headed: { type: "boolean", default: false },
    timeout: { type: "string", default: String(DEFAULT_TIMEOUT_MS) },
  },
  allowPositionals: true,
});
const [file] = positionals;
if (file === undefined || positionals.length > 1) {
  fail("Give one export: its .zip, or its steps.json.");
}
if (!file.endsWith(".zip") && !file.endsWith(".json")) {
  fail(`Give the export's .zip or its steps.json, not "${file}".`);
}
const timeoutMs = Number(values.timeout);
if (!Number.isInteger(timeoutMs) || timeoutMs < 0) {
  fail(`--timeout takes milliseconds, not "${values.timeout}".`);
}
const base = values["base-url"];
if (base !== undefined && !(URL.canParse(base) && /^https?:$/u.test(new URL(base).protocol))) {
  fail(`--base-url takes an origin such as https://test.example.ch, not "${base}".`);
}
const exported = ExportSchema.parse(JSON.parse(await exportedJson(file)));
const firstNavigation = exported.steps.find((step) => step.target === null);
const appOrigin = firstNavigation === undefined ? null : new URL(firstNavigation.url).origin;

const browser = await chromium.launch({ channel: "chromium", headless: !values.headed });
const lines: Line[] = [];
try {
  const page = await browser.newPage();
  let dialogs = 0;
  // The recording does not say what the tester answered; accepting lets a confirmed action go on, as it did.
  page.on("dialog", (dialog) => {
    dialogs += 1;
    void dialog.accept();
  });
  const replay: Replay = { page, timeoutMs, rebase: rebaser(appOrigin, base) };
  const width = Math.max(...exported.steps.map((step) => label(step).length));
  for (const [index, step] of exported.steps.entries()) {
    const dialogsBefore = dialogs;
    let line: Line;
    try {
      line =
        step.target === null
          ? await navigate(replay, replay.rebase(step.url), index === 0)
          : await replayElement(replay, step, exported.steps[index + 1]?.target === null);
    } catch (error) {
      line = { outcome: "failed", detail: errorText(error), skipped: null };
    }
    if (dialogs > dialogsBefore) {
      line = { ...line, detail: [line.detail, "dialog accepted"].filter(Boolean).join(" · ") };
    }
    lines.push(line);
    const number = String(index + 1).padEnd(String(exported.steps.length).length);
    console.log(
      `${MARK[line.outcome]} ${number}  ${label(step).padEnd(width)}  ${line.detail}`.trimEnd(),
    );
  }
} finally {
  await browser.close();
}

const count = (outcome: Outcome): number => lines.filter((line) => line.outcome === outcome).length;
const skippedCount = (skip: Skip): number => lines.filter((line) => line.skipped === skip).length;
const replayed = count("replayed") + count("fragile") + count("loaded");
const summary = [
  `${String(replayed)} of ${String(lines.length)} steps replayed`,
  plural(count("fragile"), "fragile locator"),
  plural(count("lost"), "lost step"),
  ...(count("failed") > 0 ? [plural(count("failed"), "failed step")] : []),
  ...(count("loaded") > 0 ? [`${plural(count("loaded"), "navigation")} loaded directly`] : []),
  ...(skippedCount("masked") > 0
    ? [`${plural(skippedCount("masked"), "masked value")} not typed`]
    : []),
  ...(skippedCount("file") > 0
    ? [`${plural(skippedCount("file"), "file input")} not uploaded`]
    : []),
];
console.log(`\n${summary.join(" · ")}`);
process.exit(count("lost") + count("failed") > 0 ? 1 : 0);
