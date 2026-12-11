// Runs the headless checks of `e2e/` (every `*.e2e.ts`, or the ones named) side by side, on one build of `dist/`.
// Each file launches its own Chromium on its own ports and profile, so they share nothing but the machine; they spend
// most of their time waiting on the page, so more of them run at once than there are processors.
// A file's output is printed whole when it ends, then a total: files, `ok` and `FAIL` lines, time.
//
//   bun scripts/e2e.ts                    every file, build first, `--jobs` at a time
//   bun scripts/e2e.ts shot-mask export   these files only
//   bun scripts/e2e.ts --no-build         reuse the `dist/` there is
//   bun scripts/e2e.ts --jobs 1           one file at a time, as the check ran before
import { cpus } from "node:os";
import { basename, join } from "node:path";

import { endedLine } from "../e2e/checks.ts";
import { browserVersion } from "../e2e/kit.ts";

const ROOT = join(import.meta.dir, "..");

/** Files that take an argument naming a part of what they check, run as one process per part. */
const PARTS: Readonly<Record<string, readonly string[]>> = {
  "shot-widgets": ["masked", "clear"],
  "shot-mask": ["page", "drawn", "turned"],
};

/**
 * Seconds each run measured in a cloud session, used only to start the longest first: a run missing here
 * counts as half a minute. The time of the whole is about the longest run's, `extension`, once there are enough jobs.
 */
const SECONDS: Readonly<Record<string, number>> = {
  extension: 97,
  "shot-widgets masked": 71,
  "shot-widgets clear": 71,
  "shot-mask page": 55,
  "shot-mask drawn": 40,
  "shot-mask turned": 30,
  export: 45,
  typing: 43,
  echo: 35,
  "shot-route": 65,
  "blank-frames": 35,
  "widget-page": 40,
};

interface Options {
  readonly names: readonly string[];
  readonly jobs: number;
  readonly build: boolean;
}

function parse(args: readonly string[]): Options {
  const names: string[] = [];
  let jobs = Math.min(6, cpus().length + 2);
  let build = true;
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? "";
    if (arg === "--no-build") {
      build = false;
    } else if (arg === "--jobs") {
      jobs = Number(args[(at += 1)]);
      if (!Number.isInteger(jobs) || jobs < 1) {
        throw new Error("--jobs takes a whole number, 1 or more.");
      }
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option ${arg}.`);
    } else {
      names.push(arg.replace(/\.e2e\.ts$/u, "").replace(/^e2e\//u, ""));
    }
  }
  return { names, jobs, build };
}

/** One process: a file, and the part of it to run when it has parts. */
interface Run {
  readonly file: string;
  readonly part: string | null;
  readonly label: string;
}

const seconds = ({ label }: Run): number => SECONDS[label] ?? 30;

interface Result {
  readonly run: Run;
  readonly code: number;
  readonly seconds: number;
  readonly output: string;
}

async function runOne(run: Run): Promise<Result> {
  const started = performance.now();
  const child = Bun.spawn(
    ["bun", join("e2e", `${run.file}.e2e.ts`), ...(run.part === null ? [] : [run.part])],
    {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { run, code, seconds: (performance.now() - started) / 1000, output: `${stdout}${stderr}` };
}

const count = (output: string, mark: string): number =>
  output.split("\n").filter((line) => line.startsWith(mark)).length;

/**
 * Why a run failed, or "" when it passed. A run passes only when it exited with 0, printed no `FAIL` line and at least
 * one `ok`, and ended on `endedLine` with the counts of the lines it printed: a file that stops before `finish`, whose
 * `finish` answers 0 over a failure, or that checks nothing, is not green.
 */
export function verdict(code: number, output: string): string {
  const [ok, fail] = [count(output, "ok  "), count(output, "FAIL")];
  const ended = output.split("\n").filter((line) => line.startsWith("ended: "));
  if (code !== 0) {
    return `exit code ${String(code)}`;
  }
  if (fail > 0) {
    return `${String(fail)} FAIL line(s) under exit code 0`;
  }
  if (ok === 0) {
    return "no check ran";
  }
  if (ended.length === 0) {
    return "it ended before `finish`: no count of its checks";
  }
  if (ended.length > 1 || ended[0] !== endedLine(ok, fail)) {
    return `it printed ${String(ok)} ok and ${String(fail)} FAIL, then ${ended.map((line) => `"${line}"`).join(", ")}`;
  }
  return "";
}

/** The runs: of the files named, or of every `*.e2e.ts`, one per part; the longest first. */
function chosen(options: Options): Run[] {
  const found = [...new Bun.Glob("*.e2e.ts").scanSync(join(ROOT, "e2e"))]
    .map((file) => basename(file, ".e2e.ts"))
    .toSorted();
  const unknown = options.names.filter((name) => !found.includes(name));
  if (unknown.length > 0) {
    throw new Error(
      `No e2e/${unknown.join(".e2e.ts, e2e/")}.e2e.ts. There are: ${found.join(", ")}.`,
    );
  }
  const named = options.names.length > 0 ? options.names : found;
  return named
    .flatMap((file) =>
      (PARTS[file] ?? [null]).map((part) => ({
        file,
        part,
        label: part === null ? file : `${file} ${part}`,
      })),
    )
    .toSorted((a, b) => seconds(b) - seconds(a));
}

/** Runs `runs`, `jobs` at a time, printing each one's output whole as it ends. */
async function runAll(runs: readonly Run[], jobs: number): Promise<Result[]> {
  const results: Result[] = [];
  const queue = [...runs];
  await Promise.all(
    Array.from({ length: Math.min(jobs, runs.length) }, async () => {
      for (let run = queue.shift(); run !== undefined; run = queue.shift()) {
        const result = await runOne(run);
        results.push(result);
        const problem = verdict(result.code, result.output);
        const state = problem === "" ? "passed" : `FAILED, ${problem}`;
        console.log(
          `\n── e2e/${run.file}.e2e.ts${run.part === null ? "" : ` ${run.part}`}: ${state}, ${result.seconds.toFixed(1)} s\n${result.output.trimEnd()}`,
        );
      }
    }),
  );
  return results;
}

async function main(): Promise<number> {
  const options = parse(Bun.argv.slice(2));
  const runs = chosen(options);
  const started = performance.now();
  if (options.build) {
    const built = Bun.spawnSync(["bun", "scripts/build.ts"], {
      cwd: ROOT,
      stdout: "inherit",
      stderr: "inherit",
    });
    if (built.exitCode !== 0) {
      console.error("The build failed: no check ran.");
      return 1;
    }
  }
  console.log(`Browser: ${await browserVersion()}`);
  console.log(
    `e2e: ${runs.map(({ label }) => label).join(", ")}; ${String(options.jobs)} at a time`,
  );
  const results = await runAll(runs, options.jobs);
  const failed = results.filter(({ code, output }) => verdict(code, output) !== "");
  const ok = results.reduce((sum, { output }) => sum + count(output, "ok  "), 0);
  const fail = results.reduce((sum, { output }) => sum + count(output, "FAIL"), 0);
  const total = (performance.now() - started) / 1000;
  console.log(
    `\ne2e: ${String(results.length - failed.length)}/${String(results.length)} runs passed, ` +
      `${String(ok)} ok, ${String(fail)} FAIL, ${total.toFixed(0)} s` +
      (failed.length > 0 ? `\nfailed: ${failed.map(({ run }) => run.label).join(", ")}` : ""),
  );
  return failed.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  process.exit(await main());
}
