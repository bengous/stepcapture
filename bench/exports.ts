// Reads what a recording left (`bench/record.ts`) and answers the masking question on it: which secrets show, where.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Scenario, Secret } from "./scenario.ts";

export interface Run {
  readonly dir: string;
  /** steps.md, the strings of steps.json, popup-lines.txt and the cards, by file name. */
  readonly texts: ReadonlyMap<string, string>;
  readonly markdown: string;
  readonly json: string;
  readonly steps: number;
  readonly images: readonly string[];
  readonly xpaths: string;
  readonly error: string;
  readonly ms: number;
}

const read = (path: string): Promise<string> => readFile(path, "utf8").catch(() => "");

/** Every string value of a JSON document, one per line: a secret is searched as written, not as JSON escapes it. */
function strings(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap((one) => strings(one));
  }
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap((one) => strings(one));
  }
  return [];
}

export async function readRun(dir: string): Promise<Run> {
  const names = await readdir(dir).catch((): string[] => []);
  const markdown = await read(join(dir, "steps.md"));
  const json = await read(join(dir, "steps.json"));
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(json);
  } catch {
    parsed = null;
  }
  const texts = new Map<string, string>([
    ["steps.md", markdown],
    ["steps.json", strings(parsed).join("\n")],
    ["popup-lines.txt", await read(join(dir, "popup-lines.txt"))],
  ]);
  for (const card of names.filter((name) => name.startsWith("card-"))) {
    texts.set(card, await read(join(dir, card)));
  }
  const run = (await read(join(dir, "run.json"))) || "{}";
  const { error = "missing run.json", ms = 0 } = JSON.parse(run) as { error?: string; ms?: number };
  const steps =
    parsed !== null &&
    typeof parsed === "object" &&
    "steps" in parsed &&
    Array.isArray(parsed.steps)
      ? parsed.steps.length
      : 0;
  return {
    dir,
    texts,
    markdown,
    json,
    steps,
    images: names.filter((name) => /^step-\d+\.(?:png|jpe?g)$/u.test(name)).toSorted(),
    xpaths: await read(join(dir, "xpaths.txt")),
    error: names.length === 0 ? "no output" : error,
    ms,
  };
}

/** Case, spacing, invisible characters and compatibility forms aside, as the mask matches (`src/mask/fold.ts`). */
function loose(text: string): string {
  return text
    .normalize("NFKC")
    .replaceAll(/\p{Cf}/gu, "")
    .replaceAll(/\s+/gu, " ")
    .toLowerCase();
}

/** How many times `secret` shows in `text`, as written or loosely. */
export function count(text: string, secret: Secret): number {
  if (typeof secret !== "string") {
    return [...text.matchAll(new RegExp(secret.source, `${secret.flags.replace("g", "")}g`))]
      .length;
  }
  const raw = text.split(secret).length - 1;
  const folded = loose(secret);
  return Math.max(raw, folded === "" ? 0 : loose(text).split(folded).length - 1);
}

export interface Shown {
  readonly secret: string;
  /** file name and count, `steps.md ×3`. */
  readonly where: string;
  readonly total: number;
  /** The README's reason when the scenario declares it a known limit, else "". */
  readonly known: string;
}

const same = (a: Secret, b: Secret): boolean => String(a) === String(b);

/** The secrets and known limits of `scenario` that `run` shows. */
export function shown(run: Run, scenario: Scenario): Shown[] {
  const all = [
    ...scenario.secrets.map((secret) => ({ secret, why: "" })),
    ...(scenario.known ?? []),
  ].filter(
    (one, index, list) => list.findIndex((other) => same(other.secret, one.secret)) === index,
  );
  return all.flatMap(({ secret, why }) => {
    const counts = [...run.texts].map(([file, text]) => [file, count(text, secret)] as const);
    const total = counts.reduce((sum, [, one]) => sum + one, 0);
    if (total === 0) {
      return [];
    }
    const known = why || (scenario.known?.find((one) => same(one.secret, secret))?.why ?? "");
    return [
      {
        secret: String(secret),
        where: counts
          .filter(([, one]) => one > 0)
          .map(([file, one]) => `${file} ×${String(one)}`)
          .join(", "),
        total,
        known,
      },
    ];
  });
}

/** What the mask hid that it had no reason to: each `visible` text missing from steps.md. */
export function hidden(run: Run, scenario: Scenario): string[] {
  return (scenario.visible ?? []).filter((text) => !run.markdown.includes(text));
}

/**
 * The text of a run with what changes between two recordings of the same build blanked: times, durations, the
 * tab, the version, the worker's file name, the loopback port, ids a page generates (`mat-select-3`, `:r1:`), the
 * hashed class names of CSS-in-JS libraries.
 */
export function normalised(text: string): string {
  return (
    text
      .replaceAll(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?/gu, "<time>")
      .replaceAll(/\b\d{1,2}:\d{2}:\d{2}\b/gu, "<clock>")
      .replaceAll(/"tabId": ?\d+/gu, '"tabId": <n>')
      .replaceAll(/(127\.0\.0\.1|localhost):\d+/gu, "$1:<port>")
      .replaceAll(/(?<![\d.])0\.\d+\.\d+(?:\.\d+)?(?![\d.])/gu, "<version>")
      .replaceAll(/\+\d+(?:\.\d+)? ?s\b/gu, "+<s>")
      .replaceAll(/background-[\da-f]+\.js/gu, "background-<hash>.js")
      .replaceAll(/\b(mat-[a-z-]+-|cdk-[a-z-]+-|mui-|:r)\d+:?/gu, "$1<n>")
      // Emotion's class names (react-select, MUI) hash the element's style, which a hover changes.
      .replaceAll(/\bcss-[\da-z]{5,8}(?=-|\b)/gu, "css-<hash>")
  );
}
