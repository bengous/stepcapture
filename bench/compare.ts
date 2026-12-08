// `bun run bench compare`: the same scenarios recorded with main's build and the branch's, masked and not, and what
// differs. Text once normalised (`normalised` in exports.ts), the first XPath of each `act` on the live page, the
// secrets each side shows, and the screenshots' covers. Base is recorded twice where a page can vary (masked runs,
// third-party sites): a difference base shows with itself is the page's, not the change's.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { hidden, normalised, readRun, type Run, shown } from "./exports.ts";
import { imageReader, lessCovered, type Reader } from "./images.ts";
import { buildHere, buildOf, dropBuild, type Recording, recordAll } from "./runs.ts";
import type { Scenario } from "./scenario.ts";

export interface CompareOptions {
  readonly base: string;
  /** A build to use as base instead of building `base`, which then only names it. */
  readonly baseDist?: string;
  /** A ref to build, or "" for the working tree as it is. */
  readonly head: string;
  /** A build to use as head instead of building `head`, which then only names it. */
  readonly headDist?: string;
  readonly scenarios: readonly Scenario[];
  readonly mask: string;
  readonly noise: boolean;
  readonly out: string;
  readonly parallel: number;
  /** Reads the recordings an earlier run left in `out` again, without building or recording. */
  readonly reuse: boolean;
}

const RANK: Readonly<Record<string, number>> = {
  exact: 4,
  centre: 4,
  inside: 3,
  around: 1,
  other: 0,
  many: 0,
};

/** `act` label and step kind, in order, to the first XPath's verdict (`bench/record.ts`). */
function locators(run: Run): Map<string, string> {
  const found = new Map<string, string>();
  for (const line of run.xpaths.split("\n").filter((one) => one !== "")) {
    const [label = "", what = "", verdict = "", basis = "", xpath = ""] = line.split("\t");
    let key = `${label} · ${what.split(" ")[0] ?? ""}`;
    for (let index = 2; found.has(key); index += 1) {
      key = `${label} · ${what.split(" ")[0] ?? ""} #${String(index)}`;
    }
    found.set(key, `${verdict} ${basis} ${xpath} (${what})`.trim());
  }
  return found;
}

function diffFile(a: string, b: string, path: string): Promise<number> {
  const lines = Bun.spawnSync(["diff", "-u", "--label", "base", "--label", "head", a, b], {
    stdout: "pipe",
  }).stdout.toString();
  return writeFile(path, lines).then(
    () => lines.split("\n").filter((line) => /^[-+][^-+]/u.test(line)).length,
  );
}

interface Side {
  readonly base: Run;
  readonly head: Run;
  readonly again: Run | null;
}

async function textFindings(side: Side, dir: string): Promise<string[]> {
  const lines: string[] = [];
  for (const file of ["steps.md", "steps.json", "popup-lines.txt"]) {
    const read = (run: Run): string =>
      normalised(
        file === "steps.md"
          ? run.markdown
          : file === "steps.json"
            ? run.json
            : (run.texts.get(file) ?? ""),
      );
    const [base, head] = [read(side.base), read(side.head)];
    if (base === head) {
      continue;
    }
    await writeFile(join(dir, `base.${file}`), base);
    await writeFile(join(dir, `head.${file}`), head);
    const changed = await diffFile(
      join(dir, `base.${file}`),
      join(dir, `head.${file}`),
      join(dir, `${file}.diff`),
    );
    const varies =
      side.again !== null && read(side.again) !== base
        ? " (base differs from itself too: the page varies)"
        : "";
    lines.push(`DIFF ${file}: ${String(changed)} lines, ${join(dir, `${file}.diff`)}${varies}`);
  }
  const [base, head] = [locators(side.base), locators(side.head)];
  const again = side.again === null ? null : locators(side.again);
  for (const [key, was] of base) {
    const now = head.get(key);
    // Which steps fall under one action's label depends on when they reach storage: when the base's second recording
    // gives that label another step, the page or its timing varies, not the build.
    if (again !== null && again.get(key) !== was) {
      continue;
    }
    const [rankWas, rankNow] = [RANK[was.split(" ")[0] ?? ""], RANK[now?.split(" ")[0] ?? ""]];
    if (
      now === undefined ||
      rankWas === undefined ||
      rankNow === undefined ||
      rankWas === rankNow
    ) {
      continue;
    }
    lines.push(
      `${rankNow < rankWas ? "WORSE-LOCATOR" : "better locator"} ${key}: base ${was} → head ${now}`,
    );
  }
  return lines;
}

function maskFindings(side: Side, scenario: Scenario): string[] {
  const lines: string[] = [];
  const total = (run: Run, secret: string): number =>
    shown(run, scenario).find((one) => one.secret === secret)?.total ?? 0;
  for (const one of shown(side.head, scenario)) {
    const before = total(side.base, one.secret);
    if (one.total > before) {
      lines.push(
        `${one.known === "" ? "LEAK" : "more known"} "${one.secret}": head ${one.where}, base ×${String(before)}${one.known === "" ? "" : ` (${one.known})`}`,
      );
    }
  }
  const fixed = shown(side.base, scenario).filter((one) => total(side.head, one.secret) === 0);
  if (fixed.length > 0) {
    lines.push(
      `fixed: ${String(fixed.length)} shown by base, none by head: ${fixed.map(({ secret }) => `"${secret}"`).join(" ")}`,
    );
  }
  const hiddenBefore = new Set(hidden(side.base, scenario));
  for (const text of hidden(side.head, scenario).filter((one) => !hiddenBefore.has(one))) {
    lines.push(`OVER-MASKED "${text}": in base's steps.md, not in head's`);
  }
  const floor = scenario.minSteps ?? 0;
  if (side.head.steps < floor && side.base.steps >= floor) {
    lines.push(`SHORT head ${String(side.head.steps)} steps, base ${String(side.base.steps)}`);
  }
  if (side.base.steps < floor && side.head.steps >= floor) {
    lines.push(
      `fixed: base stopped at ${String(side.base.steps)} steps, head has ${String(side.head.steps)}`,
    );
  }
  return lines;
}

async function imageFindings(side: Side, reader: Reader, dir: string): Promise<string[]> {
  const lines: string[] = [];
  const both = side.base.images.filter((name) => side.head.images.includes(name));
  if (side.base.steps !== side.head.steps) {
    lines.push(
      `steps differ (base ${String(side.base.steps)}, head ${String(side.head.steps)}): images paired by number`,
    );
  }
  let gained = 0;
  const less: { name: string; lost: number; ink: number; noise: number; box: string }[] = [];
  for (const name of both) {
    const again = side.again?.images.includes(name) === true ? join(side.again.dir, name) : null;
    const covers = await reader.covers(
      join(side.base.dir, name),
      join(side.head.dir, name),
      again,
      join(dir, `lost-${name}`),
    );
    gained += covers.gained > 200 && covers.gained > 2 * covers.noise ? 1 : 0;
    if (covers.sizeDiffers) {
      lines.push(`image ${name}: sizes differ`);
    } else if (lessCovered(covers)) {
      less.push({
        name,
        lost: covers.lost,
        ink: covers.ink,
        noise: covers.noise,
        box: JSON.stringify(covers.box),
      });
    }
  }
  const [first] = less;
  if (first !== undefined) {
    const worst = less.reduce((one, other) => (other.lost > one.lost ? other : one), first);
    lines.push(
      `LESS-COVERED ${String(less.length)} image(s), ${less.map(({ name }) => name.replace(/\.\w+$/u, "")).join(" ")}: up to ${String(worst.lost)} px covered in base are not in head, ${String(worst.ink)} of them dark as text (base varies by ${String(worst.noise)}), in ${worst.name} at ${worst.box}; lost pixels tinted red in ${join(dir, "lost-*.png")}`,
    );
  }
  if (gained > 0) {
    lines.push(
      `more covered in head than base: ${String(gained)} image(s) (over-masking, or a fix)`,
    );
  }
  return lines;
}

export async function compare(
  options: CompareOptions,
  say: (line: string) => void = (line) => {
    console.log(line);
  },
): Promise<number> {
  const builds = join(options.out, "builds");
  const masks = options.mask === "on" ? [true] : options.mask === "off" ? [false] : [true, false];
  const plan: Recording[] = [];
  const named = { base: options.base, head: options.head || "the working tree" };
  for (const scenario of options.scenarios) {
    for (const mask of masks) {
      const dir = join(options.out, scenario.id, mask ? "masked" : "clear");
      const timeoutMs = scenario.where === "trap" ? 240_000 : 360_000;
      const sides: [string, "base" | "head"][] = [
        ["base", "base"],
        ["head", "head"],
      ];
      if (options.noise && (mask || scenario.where === "site")) {
        sides.push(["base-again", "base"]);
      }
      plan.push(
        ...sides.map(([name, build]) => ({
          scenario: scenario.id,
          dist: join(builds, build),
          out: join(dir, name),
          mask,
          timeoutMs,
        })),
      );
    }
  }
  if (!options.reuse) {
    await rm(options.out, { recursive: true, force: true });
    await mkdir(options.out, { recursive: true });
    const base =
      options.baseDist === undefined
        ? await buildOf(options.base, join(builds, "base"))
        : { dist: options.baseDist, commit: "given" };
    const head =
      options.headDist === undefined
        ? options.head === ""
          ? { dist: await buildHere(join(builds, "head")), commit: "working tree" }
          : await buildOf(options.head, join(builds, "head"))
        : { dist: options.headDist, commit: "given" };
    named.base = `${options.base} (${base.commit})`;
    named.head = `${options.head || "the working tree"} (${head.commit})`;
    say(
      `base ${named.base}, head ${named.head}: ${String(plan.length)} recordings, ${String(options.parallel)} at a time`,
    );
    const dists = { [join(builds, "base")]: base.dist, [join(builds, "head")]: head.dist };
    await recordAll(
      plan.map((one) => ({ ...one, dist: dists[one.dist] ?? one.dist })),
      options.parallel,
      say,
    );
    if (options.baseDist === undefined) {
      await dropBuild(join(builds, "base"));
    }
    if (options.headDist === undefined) {
      await dropBuild(join(builds, "head"));
    }
  }

  const reader = await imageReader();
  const report: string[] = [`# Bench: ${named.base} against ${named.head}`, ""];
  let found = false;
  try {
    for (const scenario of options.scenarios) {
      for (const mask of masks) {
        const dir = join(options.out, scenario.id, mask ? "masked" : "clear");
        const side: Side = {
          base: await readRun(join(dir, "base")),
          head: await readRun(join(dir, "head")),
          again: plan.some(({ out }) => out === join(dir, "base-again"))
            ? await readRun(join(dir, "base-again"))
            : null,
        };
        const lines = [
          ...[side.base, side.head].flatMap((run) =>
            run.error === "" ? [] : [`FAILED ${run.dir}: ${run.error.split("\n")[0] ?? ""}`],
          ),
          ...(await textFindings(side, dir)),
          ...(mask ? maskFindings(side, scenario) : []),
          ...(mask ? await imageFindings(side, reader, dir) : []),
        ];
        const alarm = lines.some((line) =>
          /^(?:FAILED|LEAK|OVER-MASKED|SHORT|LESS-COVERED|WORSE-LOCATOR)/u.test(line),
        );
        found ||= alarm;
        const state = alarm
          ? "FIND"
          : lines.some((line) => line.startsWith("DIFF"))
            ? "diff"
            : "ok  ";
        report.push(
          `${state} ${scenario.id} ${mask ? "masked" : "clear"}: ${String(side.base.steps)} → ${String(side.head.steps)} steps`,
          ...lines.map((line) => `     ${line}`),
        );
      }
    }
  } finally {
    await reader.close();
  }
  report.push("", `Recordings and diffs in ${options.out}`);
  await writeFile(join(options.out, "report.md"), `${report.join("\n")}\n`);
  say(report.join("\n"));
  return found ? 1 : 0;
}
