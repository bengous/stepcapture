#!/usr/bin/env bun
// Counts the code written twice: a copy teaches the next agent to copy again, so each area has a budget of copied
// lines, today's count, which may go down and never up (`.claude/rules/checks.md`).
// Usage: bun run duplication            (exit code 1, and the copies of an area over its budget, when one is)
//        bun run duplication --list     (every copy, whatever the budgets)
//
// A line is compared once trimmed and its spaces collapsed. Lines that say nothing of their own are left out before
// comparing: blank lines, comments, imports, and lines with no letter or digit (`});`). A copy is a run of `WINDOW`
// such lines found at two places or more; each line of every place counts once.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** How many lines that say something a run must hold to count as a copy. */
export const WINDOW = 6;

/** The areas and their budgets, in copied lines: the files under each folder, compared among themselves. */
const BUDGETS: readonly {
  readonly area: string;
  readonly folders: readonly string[];
  readonly budget: number;
}[] = [
  { area: "e2e/", folders: ["e2e/"], budget: 153 },
  { area: "src/, scripts/, bench/", folders: ["src/", "scripts/", "bench/"], budget: 123 },
];

/** A line holding one word or value alone, as a formatter splits a call's arguments (`null,`). */
const ONE_WORD = /^[\w$.'"`]+[,;)\]}]*$/u;

interface Line {
  readonly file: string;
  /** Its number in the file, from 1. */
  readonly at: number;
  readonly text: string;
}

/** The lines of `code` that say something, as compared. */
export function significant(file: string, code: string): Line[] {
  const lines: Line[] = [];
  let inImport = false;
  let inComment = false;
  for (const [index, raw] of code.split("\n").entries()) {
    const text = raw.trim().replaceAll(/\s+/gu, " ");
    if (inComment || text.startsWith("/*")) {
      inComment = !text.includes("*/");
    } else if (inImport || /^(?:import\b|export [{*])/u.test(text)) {
      inImport = !text.endsWith(";");
    } else if (!text.startsWith("//") && /[\p{L}\d]/u.test(text) && !ONE_WORD.test(text)) {
      lines.push({ file, at: index + 1, text });
    }
  }
  return lines;
}

/** The copies found: how many lines they hold, and each copy as its places (`file:first-last`). */
export interface Copies {
  readonly lines: number;
  readonly groups: readonly string[][];
}

/** The copies among `files`, each given as its significant lines. */
export function copies(files: readonly (readonly Line[])[]): Copies {
  const places = new Map<string, Line[][]>();
  for (const lines of files) {
    for (let start = 0; start + WINDOW <= lines.length; start += 1) {
      const run = lines.slice(start, start + WINDOW);
      const key = run.map(({ text }) => text).join("\n");
      places.set(key, [...(places.get(key) ?? []), run]);
    }
  }
  const copied = new Map<string, Line>();
  const seen: Line[][][] = [];
  for (const runs of places.values()) {
    if (runs.length > 1) {
      seen.push(runs);
      for (const line of runs.flat()) {
        copied.set(`${line.file}:${String(line.at)}`, line);
      }
    }
  }
  return { lines: copied.size, groups: grouped(seen) };
}

/** Runs that overlap, in the same files, read as one copy from its first line to its last. */
function grouped(seen: readonly Line[][][]): string[][] {
  const groups: { first: Line[]; last: Line[] }[] = [];
  for (const runs of seen) {
    const first = runs.map((run) => run[0]);
    const last = runs.map((run) => run.at(-1));
    const extended = groups.find(
      (group) =>
        group.last.length === runs.length &&
        group.last.every((line, at) => {
          const next = first[at];
          return next !== undefined && next.file === line.file && next.at <= line.at;
        }),
    );
    if (extended === undefined) {
      groups.push({
        first: first.flatMap((line) => line ?? []),
        last: last.flatMap((line) => line ?? []),
      });
    } else {
      extended.last = last.flatMap((line) => line ?? []);
    }
  }
  return groups.map(({ first, last }) =>
    first.map((line, at) => `${line.file}:${String(line.at)}-${String(last[at]?.at ?? line.at)}`),
  );
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  const list = Bun.argv.includes("--list");
  // Files not yet added count too: a copy is refused before it is committed.
  const files = Bun.spawnSync(
    ["git", "ls-files", "--cached", "--others", "--exclude-standard", "*.ts"],
    {
      cwd: root,
    },
  )
    .stdout.toString()
    .split("\n")
    .filter((file) => file !== "" && !file.endsWith(".d.css.ts"));
  let over = false;
  for (const { area, folders, budget } of BUDGETS) {
    const found = copies(
      files
        .filter((file) => folders.some((folder) => file.startsWith(folder)))
        .map((file) => significant(file, readFileSync(join(root, file), "utf8"))),
    );
    console.log(`${area}: ${String(found.lines)} copied lines (budget ${String(budget)})`);
    if (list || found.lines > budget) {
      for (const group of found.groups) {
        console.log(`  ${group.join("  =  ")}`);
      }
    }
    over ||= found.lines > budget;
  }
  if (over) {
    console.error(
      "\nCopied lines over the budget: share the copy in a helper both files import; a budget is never raised.",
    );
    process.exit(1);
  }
}
