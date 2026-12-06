// `bun run bench mutate`: breaks the code on purpose and says which check sees it. Each mutation replaces one text
// that occurs exactly once in a file (or applies a patch), rebuilds dist/ (a check of the extension otherwise runs
// the unbroken build), runs its checks, and restores the file whatever happens. A mutation no check turns red is a
// protection nothing tests.
//
//   bun run bench mutate --name "no fold" --file src/mask/fold.ts --from 'A' --to 'B' --check unit:src/mask --check e2e:typing
//   bun run bench mutate mutations.ts     (a file whose `mutations` export lists them: see `Mutation` below)
//
// A check is `unit:<path>` (bun test), `e2e:<name>` (bun e2e/<name>.e2e.ts), `trap:<id>` (that bench scenario
// recorded masked, judged alone as `bench leaks` does: text only), `bench:<id>` (that scenario recorded masked with
// the mutant and with the unbroken build, judged as `bench compare` does: text, locators and covers in the images)
// or `cmd:<shell command>`; red is a non-zero exit, or a finding.
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { compare } from "./compare.ts";
import { judge } from "./leaks.ts";
import { buildHere, recordAll, ROOT } from "./runs.ts";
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

/** The unbroken build, copied before the first mutation, that `bench:` checks compare the mutant with. */
const unbroken = join(tmpdir(), "bench-unbroken-dist");

/** Where the files a mutation changed are kept until restored: a run killed midway is undone by the next one. */
const SAVED = join(ROOT, ".bench-mutation.json");

async function restore(): Promise<void> {
  if (!existsSync(SAVED)) {
    return;
  }
  const saved = JSON.parse(await readFile(SAVED, "utf8")) as Record<string, string>;
  for (const [file, content] of Object.entries(saved)) {
    await writeFile(join(ROOT, file), content);
  }
  await rm(SAVED);
}

interface Outcome {
  readonly red: boolean;
  readonly detail: string;
}

async function runCheck(check: string): Promise<Outcome> {
  const [kind = "", ...parts] = check.split(":");
  const what = parts.join(":");
  if (kind === "trap") {
    const [scenario] = chosen(what);
    if (scenario === undefined) {
      return { red: true, detail: "no such scenario" };
    }
    const out = await mkdtemp(join(tmpdir(), "bench-mutate-"));
    await recordAll(
      [{ scenario: what, dist: join(ROOT, "dist"), out, mask: true, timeoutMs: 240_000 }],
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
    const out = await mkdtemp(join(tmpdir(), "bench-mutate-"));
    const said: string[] = [];
    const code = await compare(
      {
        base: "the unbroken build",
        baseDist: unbroken,
        head: "",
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
        ? ["bun", `e2e/${what}.e2e.ts`]
        : kind === "cmd"
          ? ["sh", "-c", what]
          : null;
  if (command === null) {
    return { red: true, detail: `unknown check kind ${kind}` };
  }
  const done = Bun.spawnSync(command, {
    cwd: ROOT,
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

async function apply(mutation: Mutation): Promise<string> {
  const files =
    mutation.patch === undefined
      ? [mutation.file ?? ""]
      : Bun.spawnSync(["git", "apply", "--numstat", resolve(mutation.patch)], {
          cwd: ROOT,
          stdout: "pipe",
        })
          .stdout.toString()
          .split("\n")
          .filter((line) => line !== "")
          .map((line) => line.split("\t")[2] ?? "");
  const saved: Record<string, string> = {};
  for (const file of files) {
    saved[file] = await readFile(join(ROOT, file), "utf8");
  }
  await writeFile(SAVED, JSON.stringify(saved));
  if (mutation.patch !== undefined) {
    const applied = Bun.spawnSync(["git", "apply", resolve(mutation.patch)], {
      cwd: ROOT,
      stderr: "pipe",
    });
    return applied.exitCode === 0 ? "" : `the patch does not apply: ${applied.stderr.toString()}`;
  }
  const source = saved[mutation.file ?? ""] ?? "";
  const times = source.split(mutation.from ?? "\u0000").length - 1;
  if (times !== 1) {
    return `the text occurs ${String(times)} times in ${mutation.file ?? "?"}, not once`;
  }
  await writeFile(
    join(ROOT, mutation.file ?? ""),
    source.replace(mutation.from ?? "", mutation.to ?? ""),
  );
  return "";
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

export async function mutate(args: readonly string[]): Promise<number> {
  await restore();
  const mutations = await named(args);
  const stop = (): void => {
    void restore().then(() => process.exit(130));
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  const checks = [...new Set(mutations.flatMap(({ checks: own }) => own))];
  const unreliable = new Set<string>();
  await rm(unbroken, { recursive: true, force: true });
  await cp(buildHere(), unbroken, { recursive: true });
  if (!args.includes("--no-baseline")) {
    for (const check of checks) {
      const outcome = await runCheck(check);
      console.log(
        `baseline ${outcome.red ? "RED  " : "green"} ${check}${outcome.red ? `: ${outcome.detail}` : ""}`,
      );
      if (outcome.red) {
        unreliable.add(check);
      }
    }
  }
  let [survived, skipped] = [0, 0];
  try {
    for (const mutation of mutations) {
      const refused = await apply(mutation);
      if (refused !== "") {
        console.log(`SKIPPED  ${mutation.name}: ${refused}`);
        skipped += 1;
        await restore();
        continue;
      }
      let built = true;
      try {
        buildHere();
      } catch {
        built = false;
      }
      const outcomes: (readonly [string, Outcome])[] = [];
      for (const check of built ? mutation.checks : []) {
        outcomes.push([check, await runCheck(check)]);
      }
      await restore();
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
  } finally {
    await restore();
    buildHere();
  }
  console.log(
    `\n${String(mutations.length - survived - skipped)} of ${String(mutations.length)} mutations turned a check red${skipped > 0 ? `, ${String(skipped)} could not be applied` : ""}; dist/ rebuilt from the restored code.`,
  );
  return survived === 0 && skipped === 0 ? 0 : 1;
}
