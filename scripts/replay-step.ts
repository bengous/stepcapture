// One recorded step replayed in a Playwright page: its frame, its locator, its action and what the line says.
import type { Frame, Locator, Page } from "playwright";

import { MASK } from "../src/element/element.ts";
import type { ElementDraft } from "../src/export/session.ts";

const POLL_MS = 100;
// A lower-ranked candidate can match a moment before the first one during a view change; waiting this long for the
// first one keeps the replay on the locator an agent would use, without making every fragile step wait the timeout.
const FIRST_CANDIDATE_GRACE_MS = 500;
export type Outcome = "replayed" | "fragile" | "loaded" | "lost" | "failed";
export type Skip = "masked" | "file" | null;

export interface Line {
  readonly outcome: Outcome;
  readonly detail: string;
  readonly skipped: Skip;
}

interface LiveState {
  readonly text: string;
  readonly value: string | null;
  readonly checked: boolean | null;
  readonly disabled: boolean;
  readonly visible: boolean;
}

interface Located {
  readonly locator: Locator | null;
  readonly detail: string;
  readonly first: boolean;
}

export interface Replay {
  readonly page: Page;
  readonly timeoutMs: number;
  readonly rebase: (url: string) => string;
}

export function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
}

export async function navigate(
  { page, timeoutMs }: Replay,
  url: string,
  first: boolean,
): Promise<Line> {
  if (first || page.url() === "about:blank") {
    await page.goto(url, { timeout: timeoutMs });
    return { outcome: "replayed", detail: "", skipped: null };
  }
  const reached = await page
    .waitForURL((current) => current.href === url, { timeout: timeoutMs })
    .then(() => true)
    .catch(() => false);
  if (reached) {
    return { outcome: "replayed", detail: "reached by the previous step", skipped: null };
  }
  await page.goto(url, { timeout: timeoutMs });
  return {
    outcome: "loaded",
    detail: "not reached by the previous step, loaded directly",
    skipped: null,
  };
}

/** The frame the step was recorded in, the page itself when `frameUrl` is null. */
async function frameOf(
  { page, timeoutMs }: Replay,
  frameUrl: string | null,
): Promise<Frame | null> {
  if (frameUrl === null) {
    return page.mainFrame();
  }
  const deadline = Date.now() + timeoutMs;
  do {
    const found = page.frames().find((frame) => frame.url() === frameUrl);
    if (found !== undefined) {
      return found;
    }
    await Bun.sleep(POLL_MS);
  } while (Date.now() < deadline);
  return null;
}

function counts(frame: Frame, step: ElementDraft): Promise<number[]> {
  return Promise.all(
    step.target.xpaths.map(({ xpath }) => frame.locator(`xpath=${xpath}`).count()),
  );
}

/**
 * The best-ranked candidate that matches exactly one element, and what the ones before it matched. A page may render
 * its target after the previous action settles, so the candidates are tried again until the timeout; once a later
 * candidate matches, the earlier ones get `FIRST_CANDIDATE_GRACE_MS` more.
 */
async function locate(frame: Frame, step: ElementDraft, timeoutMs: number): Promise<Located> {
  const deadline = Date.now() + timeoutMs;
  let settleAt = deadline;
  let found = await counts(frame, step);
  while (found[0] !== 1 && Date.now() < Math.min(deadline, settleAt)) {
    if (found.includes(1)) {
      settleAt = Math.min(settleAt, Date.now() + FIRST_CANDIDATE_GRACE_MS);
    }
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

/** The element's state read as the recorder's `stateOf` reads it. */
function liveState(locator: Locator): Promise<LiveState> {
  return locator.evaluate((element) => {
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
    } else if (element instanceof HTMLElement && element.isContentEditable) {
      // The root of an editable element: its text as `editableText` in `src/recorder/editable.ts` reads it.
      const parent = element.parentElement;
      if (parent === null || !parent.isContentEditable) {
        value = element.innerText
          .replaceAll(/[\u200B\u2060\uFEFF]/gu, "")
          .replaceAll("\u00A0", " ")
          .split("\n")
          .map((line) => line.trimEnd())
          .filter((line) => line.trim() !== "")
          .join("\n");
      }
    }
    return {
      text: (element.textContent ?? "").replaceAll(/\s+/gu, " ").trim().slice(0, 200),
      value,
      checked: toggle ? element.checked : null,
      disabled: element.matches(":disabled") || element.getAttribute("aria-disabled") === "true",
      visible: element.checkVisibility(),
    };
  });
}

/** The recorded facts the live element does not show; a masked value is not compared. */
function differences(recorded: ElementDraft["target"]["state"], live: LiveState): string[] {
  const differ: string[] = [];
  if (recorded.text !== live.text) {
    differ.push(`text "${live.text}", recorded "${recorded.text}"`);
  }
  if (recorded.visible !== live.visible) {
    differ.push(`visible ${String(live.visible)}, recorded ${String(recorded.visible)}`);
  }
  if (recorded.disabled !== live.disabled) {
    differ.push(`disabled ${String(live.disabled)}, recorded ${String(recorded.disabled)}`);
  }
  if (recorded.value !== MASK && recorded.value !== live.value) {
    differ.push(`value "${String(live.value)}", recorded "${String(recorded.value)}"`);
  }
  if (recorded.checked !== live.checked) {
    differ.push(`checked ${String(live.checked)}, recorded ${String(recorded.checked)}`);
  }
  return differ;
}

/** Polls the expectation until the live state matches the recorded one or the timeout elapses. */
async function expectState(locator: Locator, step: ElementDraft, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let differ = differences(step.target.state, await liveState(locator));
  while (differ.length > 0 && Date.now() < deadline) {
    await Bun.sleep(POLL_MS);
    differ = differences(step.target.state, await liveState(locator));
  }
  if (differ.length > 0) {
    throw new Error(`state differs: ${differ.join("; ")}`);
  }
}

/**
 * The indexes of the options a recorded select value names. The recorder stores each chosen option's visible text,
 * joined with ", " without escaping: an option whose whole text equals the value wins, otherwise the value is split.
 * Playwright's `{ label }` would match the `label` attribute instead of the text.
 */
function optionIndexes(select: Locator, value: string): Promise<number[]> {
  return select.evaluate((element, recorded) => {
    if (!(element instanceof HTMLSelectElement)) {
      throw new TypeError(`the target is a <${element.localName}>, not a select`);
    }
    const texts = Array.from(element.options, (option) =>
      option.text.replaceAll(/\s+/gu, " ").trim(),
    );
    if (texts.includes(recorded)) {
      return [texts.indexOf(recorded)];
    }
    if (recorded === "") {
      return [];
    }
    return recorded.split(", ").map((text) => {
      const index = texts.indexOf(text);
      if (index === -1) {
        throw new Error(`no option reads "${text}"`);
      }
      return index;
    });
  }, value);
}

interface Acted {
  readonly note: string;
  readonly skipped: Skip;
}

/** Performs the step's action, or checks its expectation. */
async function act(locator: Locator, step: ElementDraft, timeoutMs: number): Promise<Acted> {
  const { value, checked } = step.target.state;
  const options = { timeout: timeoutMs };
  switch (step.kind) {
    case "click":
      await locator.click(options);
      return { note: "", skipped: null };
    case "fill":
      if (value === MASK) {
        return { note: "masked value, not typed", skipped: "masked" };
      }
      if (
        await locator.evaluate(
          (field) => field instanceof HTMLInputElement && field.type === "file",
        )
      ) {
        return { note: "file input, nothing uploaded", skipped: "file" };
      }
      await locator.fill(value ?? "", options);
      return { note: "", skipped: null };
    case "select":
      if (value === MASK) {
        return { note: "masked value, not selected", skipped: "masked" };
      }
      await locator.selectOption(
        (await optionIndexes(locator, value ?? "")).map((index) => ({ index })),
        options,
      );
      return { note: "", skipped: null };
    case "check":
      await locator.setChecked(checked ?? true, options);
      return { note: "", skipped: null };
    case "submit":
      await locator.evaluate((form) => {
        if (!(form instanceof HTMLFormElement)) {
          throw new TypeError(`the target is a <${form.localName}>, not a form`);
        }
        form.requestSubmit();
      });
      return { note: "", skipped: null };
    case "expect":
      await expectState(locator, step, timeoutMs);
      return { note: "state as recorded", skipped: null };
  }
}

/**
 * When the next recorded step is a navigation, the action started one: the step ends once the main frame has
 * navigated and loaded, so the next step never runs on the document being replaced.
 */
export async function replayElement(
  replay: Replay,
  step: ElementDraft,
  nextNavigates: boolean,
): Promise<Line> {
  const { page, timeoutMs } = replay;
  const frameUrl = step.frameUrl === null ? null : replay.rebase(step.frameUrl);
  const frame = await frameOf(replay, frameUrl);
  if (frame === null) {
    return { outcome: "lost", detail: `no frame at ${String(frameUrl)}`, skipped: null };
  }
  const { locator, detail, first } = await locate(frame, step, timeoutMs);
  if (locator === null) {
    return { outcome: "lost", detail, skipped: null };
  }
  const navigated = page
    .waitForEvent("framenavigated", {
      predicate: (navigatedFrame) => navigatedFrame === page.mainFrame(),
      timeout: timeoutMs,
    })
    .then(
      () => true,
      () => false,
    );
  try {
    const { note, skipped } = await act(locator, step, timeoutMs);
    if (nextNavigates && (await navigated)) {
      await page.waitForLoadState("load", { timeout: timeoutMs });
    }
    return {
      outcome: first ? "replayed" : "fragile",
      detail: note === "" ? detail : `${detail} · ${note}`,
      skipped,
    };
  } catch (error) {
    return { outcome: "failed", detail: `${detail} · ${errorText(error)}`, skipped: null };
  }
}
