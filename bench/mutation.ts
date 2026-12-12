// What a mutation of `bun run bench mutate` is, whether it still applies to a tree, and what its checks say of it.
// Kept apart from `mutate.ts`, which records and builds, so that `check:fast` can tell, without writing, that every
// mutation of `bench/mutations/` still applies (`mutation.test.ts`).
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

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

/** The files a mutation changes, from the root of `root`. */
export function filesOf(mutation: Mutation, root: string): string[] {
  if (mutation.patch === undefined) {
    return [mutation.file ?? ""];
  }
  return Bun.spawnSync(["git", "apply", "--numstat", resolve(mutation.patch)], {
    cwd: root,
    stdout: "pipe",
  })
    .stdout.toString()
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.split("\t")[2] ?? "");
}

/** Why `mutation` cannot be made in the tree at `root`, or `""` when it can. Writes nothing. */
export async function refusal(mutation: Mutation, root: string): Promise<string> {
  for (const file of filesOf(mutation, root)) {
    if (!existsSync(join(root, file))) {
      return `no file ${file}`;
    }
  }
  if (mutation.patch !== undefined) {
    const checked = Bun.spawnSync(["git", "apply", "--check", resolve(mutation.patch)], {
      cwd: root,
      stderr: "pipe",
    });
    return checked.exitCode === 0 ? "" : `the patch does not apply: ${checked.stderr.toString()}`;
  }
  const source = await readFile(join(root, mutation.file ?? ""), "utf8");
  const times = source.split(mutation.from ?? "\u0000").length - 1;
  return times === 1
    ? ""
    : `the text occurs ${String(times)} times in ${mutation.file ?? "?"}, not once`;
}

/**
 * What a mutation made shows. `RED`: a check that was green on the unbroken tree turned red. `GREEN`: none did, the
 * protection is untested. `UNBUILT`: the mutant's `dist/` does not build, so no check ran on it. `NO WITNESS`: every
 * check it names was red on the unbroken tree too, so none can show it. Only `RED` proves the protection.
 */
export type Verdict = "RED" | "GREEN" | "UNBUILT" | "NO WITNESS";

export function verdictOf(
  built: boolean,
  outcomes: readonly (readonly [check: string, red: boolean])[],
  redBefore: ReadonlySet<string>,
): Verdict {
  if (!built) {
    return "UNBUILT";
  }
  const witnessed = outcomes.filter(([check]) => !redBefore.has(check));
  if (witnessed.length === 0) {
    return "NO WITNESS";
  }
  return witnessed.some(([, red]) => red) ? "RED" : "GREEN";
}
