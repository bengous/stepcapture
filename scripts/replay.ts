// Replays an exported steps.json in Playwright's Chromium and says, step by step, whether each recorded target is
// found again by its XPath candidates. Exits 1 when a step is lost or fails.
// Usage: bun run replay <steps.json> [--base-url <origin>] [--timeout <ms>] [--headed]
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { chromium } from "playwright";
import type { Frame, Locator, Page } from "playwright";
import { z } from "zod";

import { MASK } from "../src/element.ts";
import { StepDraftSchema } from "../src/session.ts";
import type { ElementDraft, StepDraft } from "../src/session.ts";

const ExportSchema = z.object({ name: z.string(), steps: z.array(StepDraftSchema) });

const ACTION_TIMEOUT_MS = 5000;
const SETTLE_MS = 3000;
const LOCATE_TIMEOUT_MS = 5000;
const POLL_MS = 100;

type Outcome = "replayed" | "fragile" | "lost" | "failed";

interface Line {
  readonly outcome: Outcome;
  readonly detail: string;
  readonly maskedSkipped: boolean;
}

interface LiveState {
  readonly text: string;
  readonly value: string | null;
  readonly checked: boolean | null;
  readonly visible: boolean;
}

const MARK: Readonly<Record<Outcome, string>> = {
  replayed: "✓",
  fragile: "!",
  lost: "✗",
  failed: "✗",
};

function rebase(url: string, base: string | undefined): string {
  if (base === undefined) {
    return url;
  }
  const recorded = new URL(url);
  return new URL(`${recorded.pathname}${recorded.search}${recorded.hash}`, base).href;
}

function label(step: StepDraft): string {
  if (step.target === null) {
    const { pathname, search } = new URL(step.url);
    return `navigate ${pathname}${search}`;
  }
  const { role, tag, name } = step.target.description;
  return `${step.kind} ${role === "" ? tag : role}${name === "" ? "" : ` "${name}"`}`;
}

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
}

async function navigate(page: Page, url: string): Promise<Line> {
  const arrived =
    page.url() !== "about:blank" &&
    (await page
      .waitForURL((current) => current.href === url, { timeout: SETTLE_MS })
      .then(() => true)
      .catch(() => false));
  if (!arrived) {
    await page.goto(url);
  }
  return {
    outcome: "replayed",
    detail: arrived ? "reached by the previous step" : "",
    maskedSkipped: false,
  };
}

/** The frame the step was recorded in, the page itself when `frameUrl` is null. */
async function frameOf(page: Page, frameUrl: string | null): Promise<Frame | null> {
  if (frameUrl === null) {
    return page.mainFrame();
  }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const found = page.frames().find((frame) => frame.url() === frameUrl);
    if (found !== undefined) {
      return found;
    }
    await Bun.sleep(100);
  }
  return null;
}

interface Located {
  readonly locator: Locator | null;
  readonly detail: string;
  readonly first: boolean;
}

/** What each candidate matches now: the count of elements it finds. */
function counts(frame: Frame, step: ElementDraft): Promise<number[]> {
  return Promise.all(
    step.target.xpaths.map(({ xpath }) => frame.locator(`xpath=${xpath}`).count()),
  );
}

/**
 * The first candidate that matches exactly one element, and what the ones before it matched. A page may render its
 * target after the previous action settles, so the candidates are tried again until `timeoutMs` elapses.
 */
async function locate(frame: Frame, step: ElementDraft, timeoutMs: number): Promise<Located> {
  const deadline = Date.now() + timeoutMs;
  let found = await counts(frame, step);
  while (!found.includes(1) && Date.now() < deadline) {
    await Bun.sleep(POLL_MS);
    found = await counts(frame, step);
  }
  const index = found.indexOf(1);
  const { xpaths } = step.target;
  const candidate = xpaths[index];
  if (candidate === undefined) {
    const detail = xpaths.length === 0 ? "the step holds no xpath" : "no xpath finds the element";
    return { locator: null, detail, first: false };
  }
  const misses = xpaths.slice(0, index).map(({ basis }, before) => {
    const count = found[before] ?? 0;
    return `xpath ${String(before + 1)} (${basis}) ${count === 0 ? "not found" : `${String(count)} matches`}`;
  });
  const hit =
    index === 0
      ? `xpath 1 (${candidate.basis}), 1 match`
      : `xpath ${String(index + 1)} (${candidate.basis}) found`;
  return {
    locator: frame.locator(`xpath=${candidate.xpath}`),
    detail: [...misses, hit].join(", "),
    first: index === 0,
  };
}

function liveState(locator: Locator): Promise<LiveState> {
  return locator.evaluate((element) => {
    const text = (element.textContent ?? "").replaceAll(/\s+/gu, " ").trim().slice(0, 200);
    const toggle =
      element instanceof HTMLInputElement &&
      (element.type === "checkbox" || element.type === "radio");
    let value: string | null = null;
    if (element instanceof HTMLSelectElement) {
      value = Array.from(element.selectedOptions, (option) =>
        option.text.replaceAll(/\s+/gu, " ").trim(),
      ).join(", ");
    } else if (
      (element instanceof HTMLInputElement && !toggle) ||
      element instanceof HTMLTextAreaElement
    ) {
      ({ value } = element);
    }
    return {
      text,
      value,
      checked: toggle ? element.checked : null,
      visible: element.checkVisibility(),
    };
  });
}

/** The recorded facts the live element no longer shows; a masked value is not compared. */
function differences(recorded: ElementDraft["target"]["state"], live: LiveState): string[] {
  const differ: string[] = [];
  if (recorded.text !== live.text) {
    differ.push(`text "${live.text}", recorded "${recorded.text}"`);
  }
  if (recorded.visible !== live.visible) {
    differ.push(`visible ${String(live.visible)}, recorded ${String(recorded.visible)}`);
  }
  if (recorded.value !== MASK && recorded.value !== live.value) {
    differ.push(`value "${String(live.value)}", recorded "${String(recorded.value)}"`);
  }
  if (recorded.checked !== live.checked) {
    differ.push(`checked ${String(live.checked)}, recorded ${String(recorded.checked)}`);
  }
  return differ;
}

/**
 * The option texts a recorded select value names. The recorder joins the chosen texts with ", " without escaping, so
 * an option whose whole text equals the value wins; otherwise the value is split on ", ".
 */
async function chosenLabels(select: Locator, value: string): Promise<{ label: string }[]> {
  const texts = await select.evaluate((element) =>
    element instanceof HTMLSelectElement
      ? Array.from(element.options, (option) => option.text.replaceAll(/\s+/gu, " ").trim())
      : [],
  );
  const labels = texts.includes(value) ? [value] : value.split(", ");
  return labels.map((text) => ({ label: text }));
}

/** Performs the step's action, or checks its expectation; returns what the line should add. */
async function act(
  locator: Locator,
  step: ElementDraft,
): Promise<{ note: string; masked: boolean }> {
  const { value, checked } = step.target.state;
  const options = { timeout: ACTION_TIMEOUT_MS };
  switch (step.kind) {
    case "click":
      await locator.click(options);
      return { note: "", masked: false };
    case "fill":
      if (value === MASK) {
        return { note: "masked value, not typed", masked: true };
      }
      await locator.fill(value ?? "", options);
      return { note: "", masked: false };
    case "select":
      if (value === MASK) {
        return { note: "masked value, not selected", masked: true };
      }
      await locator.selectOption(await chosenLabels(locator, value ?? ""), options);
      return { note: "", masked: false };
    case "check":
      await locator.setChecked(checked ?? true, options);
      return { note: "", masked: false };
    case "submit":
      await locator.evaluate((form) => {
        if (!(form instanceof HTMLFormElement)) {
          throw new TypeError(`the target is a <${form.localName}>, not a form`);
        }
        form.requestSubmit();
      });
      return { note: "", masked: false };
    case "expect": {
      const differ = differences(step.target.state, await liveState(locator));
      if (differ.length > 0) {
        throw new Error(`state differs: ${differ.join("; ")}`);
      }
      return { note: "state as recorded", masked: false };
    }
  }
}

async function replayElement(
  page: Page,
  step: ElementDraft,
  base: string | undefined,
  timeoutMs: number,
): Promise<Line> {
  const frameUrl = step.frameUrl === null ? null : rebase(step.frameUrl, base);
  const frame = await frameOf(page, frameUrl);
  if (frame === null) {
    return { outcome: "lost", detail: `no frame at ${String(frameUrl)}`, maskedSkipped: false };
  }
  const { locator, detail, first } = await locate(frame, step, timeoutMs);
  if (locator === null) {
    return { outcome: "lost", detail, maskedSkipped: false };
  }
  try {
    const { note, masked } = await act(locator, step);
    await page.waitForLoadState();
    return {
      outcome: first ? "replayed" : "fragile",
      detail: note === "" ? detail : `${detail} · ${note}`,
      maskedSkipped: masked,
    };
  } catch (error) {
    return { outcome: "failed", detail: `${detail} · ${errorText(error)}`, maskedSkipped: false };
  }
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? "" : "s"}`;
}

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    "base-url": { type: "string" },
    headed: { type: "boolean", default: false },
    timeout: { type: "string", default: String(LOCATE_TIMEOUT_MS) },
  },
  allowPositionals: true,
});
const [file] = positionals;
if (file === undefined || positionals.length > 1) {
  console.error(
    "Usage: bun run replay <steps.json> [--base-url <origin>] [--timeout <ms>] [--headed]",
  );
  process.exit(2);
}
const base = values["base-url"];
const timeoutMs = Number(values.timeout);
if (!Number.isInteger(timeoutMs) || timeoutMs < 0) {
  console.error(`--timeout takes milliseconds, not "${values.timeout}".`);
  process.exit(2);
}
const exported = ExportSchema.parse(JSON.parse(await readFile(file, "utf8")));

const browser = await chromium.launch({ channel: "chromium", headless: !values.headed });
const lines: Line[] = [];
try {
  const page = await browser.newPage();
  const width = Math.max(...exported.steps.map((step) => label(step).length));
  for (const [index, step] of exported.steps.entries()) {
    const line =
      step.target === null
        ? await navigate(page, rebase(step.url, base))
        : await replayElement(page, step, base, timeoutMs);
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
const replayed = count("replayed") + count("fragile");
const masked = lines.filter((line) => line.maskedSkipped).length;
const summary = [
  `${String(replayed)} of ${String(lines.length)} steps replayed`,
  plural(count("fragile"), "fragile locator"),
  plural(count("lost"), "lost step"),
  ...(count("failed") > 0 ? [plural(count("failed"), "failed step")] : []),
  ...(masked > 0 ? [plural(masked, "masked value") + " not typed"] : []),
];
console.log(`\n${summary.join(" · ")}`);
process.exit(count("lost") + count("failed") > 0 ? 1 : 0);
