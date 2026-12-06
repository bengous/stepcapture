// `bun run bench mutate`: breaks the code on purpose and says which check sees it. Each mutation replaces one text
// that occurs exactly once in a file (or applies a patch), rebuilds dist/ (a check of the extension otherwise runs
// the unbroken build), runs its checks, and undoes the change. A mutation no check turns red is a protection nothing
// tests.
//
// The mutations are made in a copy of the checkout under the system's temporary folder, never in the checkout: its
// source and its dist/ stay as they were whatever stops the command (Ctrl+C, kill -9, a crash), so a check or a
// recording started there afterwards, or beside it, runs the real code. A copy a killed run left is removed by the
// next run.
//
//   bun run bench mutate --name "no fold" --file src/mask/fold.ts --from 'A' --to 'B' --check unit:src/mask --check e2e:typing
//   bun run bench mutate mutations.ts     (a file whose `mutations` export lists them: see `Mutation` below)
//
// A check is `unit:<path>` (bun test), `e2e:<name>` (`bun run test:e2e <name>`), `trap:<id>` (that bench scenario
// recorded masked, judged alone as `bench leaks` does: text only), `bench:<id>` (that scenario recorded masked with
// the mutant and with the unbroken build, judged as `bench compare` does: text, locators and covers in the images)
// or `cmd:<shell command>`, all run in the copy; red is a non-zero exit, or a finding.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { compare } from "./compare.ts";
import { judge } from "./leaks.ts";
import { copyOfCheckout, recordAll } from "./runs.ts";
import { chosen } from "./scenarios.ts";

export interface Mutation {
  readonly name: string;
  /** The file, from the checkout's root, and the text replaced in it: it must occur there exactly once. */
  readonly file?: string;
  readonly from?: string;
  readonly to?: string;
  /** Or a patch `git apply` takes, from the checkout's root. */
  readonly patch?: string;
  readonly checks: readonly string[];
}

/** A run's folder is `bench-mutant-<pid>-<random>`: the copy of the checkout, the unbroken build, the recordings. */
const PREFIX = "bench-mutant-";

/** Removes the folders of runs whose process is gone. */
function dropStale(): void {
  for (const name of readdirSync(tmpdir()).filter((one) => one.startsWith(PREFIX))) {
    const pid = Number(name.slice(PREFIX.length).split("-")[0]);
    let alive = false;
    try {
      process.kill(pid, 0);
      alive = true;
    } catch {
      alive = false;
    }
    if (!alive) {
      rmSync(join(tmpdir(), name), { recursive: true, force: true });
    }
  }
}

/** Builds the copy's dist/; false when the build fails. */
function build(root: string): boolean {
  return (
    Bun.spawnSync(["bun", "scripts/build.ts"], { cwd: root, stdout: "pipe", stderr: "pipe" })
      .exitCode === 0
  );
}

interface Outcome {
  readonly red: boolean;
  readonly detail: string;
}

interface Place {
  /** The copy of the checkout, where the mutations are made. */
  readonly root: string;
  /** The unbroken build `bench:` checks compare the mutant with. */
  readonly unbroken: string;
  readonly work: string;
}

async function runCheck(check: string, { root, unbroken, work }: Place): Promise<Outcome> {
  const [kind = "", ...parts] = check.split(":");
  const what = parts.join(":");
  if (kind === "trap") {
    const [scenario] = chosen(what);
    if (scenario === undefined) {
      return { red: true, detail: "no such scenario" };
    }
    const out = await mkdtemp(join(work, "trap-"));
    await recordAll(
      [{ scenario: what, dist: join(root, "dist"), out, mask: true, timeoutMs: 240_000 }],
      1,
      () => null,
    );
    const verdict = await judge(scenario, out);
    await rm(out, { recursive: true, force: true });
    return {
      red: !verdict.passed,
      detail: verdict.lines
        .filter((line) => !line.startsWith("known"))
        .slice(0, 2)
        .join("; "),
    };
  }
  if (kind === "bench") {
    const out = await mkdtemp(join(work, "bench-"));
    const said: string[] = [];
    const code = await compare(
      {
        base: "the unbroken build",
        baseDist: unbroken,
        head: "the mutant",
        headDist: join(root, "dist"),
        scenarios: chosen(what),
        mask: "on",
        noise: true,
        out,
        parallel: 2,
        reuse: false,
      },
      (line) => said.push(line),
    );
    await rm(out, { recursive: true, force: true });
    const found = said
      .join("\n")
      .split("\n")
      .filter((line) => /^\s+(?:FAILED|LEAK|OVER|SHORT|LESS|WORSE)/u.test(line));
    return {
      red: code !== 0,
      detail: found
        .slice(0, 2)
        .map((line) => line.trim().slice(0, 160))
        .join("; "),
    };
  }
  const command =
    kind === "unit"
      ? ["bun", "test", what]
      : kind === "e2e"
        ? ["bun", "scripts/e2e.ts", "--no-build", ...what.split(",")]
        : kind === "cmd"
          ? ["sh", "-c", what]
          : null;
  if (command === null) {
    return { red: true, detail: `unknown check kind ${kind}` };
  }
  const done = Bun.spawnSync(command, {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 600_000,
  });
  const output = `${done.stdout.toString()}\n${done.stderr.toString()}`;
  const failing = output
    .split("\n")
    .filter((line) => /^(?:FAIL|\(fail\)|error:)/u.test(line.trim()));
  return { red: done.exitCode !== 0, detail: failing.slice(0, 2).join("; ").slice(0, 300) };
}

/**
 * Applies a mutation in the copy. Gives the files it changed with their content before, to undo it, or why it could
 * not be applied.
 */
async function apply(
  mutation: Mutation,
  root: string,
): Promise<{ saved: Record<string, string>; refused: string }> {
  const files =
    mutation.patch === undefined
      ? [mutation.file ?? ""]
      : Bun.spawnSync(["git", "apply", "--numstat", resolve(mutation.patch)], {
          cwd: root,
          stdout: "pipe",
        })
          .stdout.toString()
          .split("\n")
          .filter((line) => line !== "")
          .map((line) => line.split("\t")[2] ?? "");
  const saved: Record<string, string> = {};
  for (const file of files) {
    if (!existsSync(join(root, file))) {
      return { saved, refused: `no file ${file}` };
    }
    saved[file] = await readFile(join(root, file), "utf8");
  }
  if (mutation.patch !== undefined) {
    const applied = Bun.spawnSync(["git", "apply", resolve(mutation.patch)], {
      cwd: root,
      stderr: "pipe",
    });
    return {
      saved,
      refused:
        applied.exitCode === 0 ? "" : `the patch does not apply: ${applied.stderr.toString()}`,
    };
  }
  const source = saved[mutation.file ?? ""] ?? "";
  const times = source.split(mutation.from ?? "\u0000").length - 1;
  if (times !== 1) {
    return {
      saved,
      refused: `the text occurs ${String(times)} times in ${mutation.file ?? "?"}, not once`,
    };
  }
  await writeFile(
    join(root, mutation.file ?? ""),
    // A function, so that a `$&` or `$'` in the new text is written as it is, not as what `replace` makes of it.
    source.replace(mutation.from ?? "", () => mutation.to ?? ""),
  );
  return { saved, refused: "" };
}

async function undo(saved: Record<string, string>, root: string): Promise<void> {
  for (const [file, content] of Object.entries(saved)) {
    await writeFile(join(root, file), content);
  }
}

/** The mutations the command line names, inline or in a file. */
async function named(args: readonly string[]): Promise<Mutation[]> {
  const values = (flag: string): string[] =>
    args.flatMap((arg, index) =>
      arg === `--${flag}` && args[index + 1] !== undefined ? [args[index + 1] ?? ""] : [],
    );
  const [file] = args.filter(
    (arg, index) => !arg.startsWith("--") && !(args[index - 1] ?? "").startsWith("--"),
  );
  if (file !== undefined) {
    const loaded = (await import(resolve(file))) as { mutations?: Mutation[] };
    return loaded.mutations ?? [];
  }
  const [name = "mutation"] = values("name");
  const [target, from, patch] = [values("file")[0], values("from")[0], values("patch")[0]];
  return [
    {
      name,
      checks: values("check"),
      ...(patch === undefined
        ? { file: target ?? "", from: from ?? "", to: values("to")[0] ?? "" }
        : { patch }),
    },
  ];
}

const USAGE = `Names no mutation. Either a file whose \`mutations\` export lists them:
  bun run bench mutate bench/mutations/example.ts
or one mutation, a text that occurs once in a file and the checks that must turn red:
  bun run bench mutate --name NAME --file src/F.ts --from TEXT --to TEXT --check unit:src/mask --check trap:unicode
A check: unit:<path>, e2e:<name>[,<name>], trap:<scenario>, bench:<scenario>, cmd:<command>.`;

export async function mutate(args: readonly string[]): Promise<number> {
  dropStale();
  const mutations = await named(args).catch((error: unknown) => {
    console.log(String(error));
    return [];
  });
  const unnamed = mutations.filter(
    ({ file, patch, checks }) =>
      (patch === undefined && (file ?? "") === "") || checks.length === 0,
  );
  if (mutations.length === 0 || unnamed.length > 0) {
    console.log(USAGE);
    return 2;
  }
  const work = await mkdtemp(join(tmpdir(), `${PREFIX}${String(process.pid)}-`));
  const stop = (): void => {
    rmSync(work, { recursive: true, force: true });
    process.exit(130);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.on("SIGHUP", stop);
  try {
    const root = join(work, "tree");
    await copyOfCheckout(root);
    if (!build(root)) {
      console.log("The unbroken copy does not build: no mutation was tried.");
      return 1;
    }
    const place: Place = { root, unbroken: join(work, "unbroken"), work };
    await cp(join(root, "dist"), place.unbroken, { recursive: true });
    console.log(`Mutating a copy of the checkout in ${root}; the checkout is left as it is.`);
    const checks = [...new Set(mutations.flatMap(({ checks: own }) => own))];
    const unreliable = new Set<string>();
    if (!args.includes("--no-baseline")) {
      for (const check of checks) {
        const outcome = await runCheck(check, place);
        console.log(
          `baseline ${outcome.red ? "RED  " : "green"} ${check}${outcome.red ? `: ${outcome.detail}` : ""}`,
        );
        if (outcome.red) {
          unreliable.add(check);
        }
      }
    }
    let [survived, skipped] = [0, 0];
    for (const mutation of mutations) {
      const { saved, refused } = await apply(mutation, root);
      if (refused !== "") {
        console.log(`SKIPPED  ${mutation.name}: ${refused}`);
        skipped += 1;
        await undo(saved, root);
        continue;
      }
      const built = build(root);
      const outcomes: (readonly [string, Outcome])[] = [];
      for (const check of built ? mutation.checks : []) {
        outcomes.push([check, await runCheck(check, place)]);
      }
      await undo(saved, root);
      const caught = !built || outcomes.some(([check, { red }]) => red && !unreliable.has(check));
      survived += caught ? 0 : 1;
      console.log(
        `${caught ? "RED     " : "GREEN   "} ${mutation.name}${built ? "" : ": dist/ does not build"}`,
      );
      for (const [check, { red, detail }] of outcomes) {
        const note = unreliable.has(check) ? " (red before the mutation too)" : "";
        console.log(
          `         ${red ? "red  " : "green"} ${check}${red && detail !== "" ? `: ${detail}` : ""}${note}`,
        );
      }
    }
    console.log(
      `\n${String(mutations.length - survived - skipped)} of ${String(mutations.length)} mutations turned a check red${skipped > 0 ? `, ${String(skipped)} could not be applied` : ""}; the checkout and its dist/ were not touched.`,
    );
    return survived === 0 && skipped === 0 ? 0 : 1;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
