// Builds of the extension to compare, and recordings run a few at a time.
import { existsSync } from "node:fs";
import { cp, lstat, mkdir, readlink, rm, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";

export const ROOT = join(import.meta.dir, "..");

function run(command: readonly string[], cwd: string): { code: number; out: string } {
  const done = Bun.spawnSync([...command], { cwd, stdout: "pipe", stderr: "pipe" });
  return { code: done.exitCode, out: `${done.stdout.toString()}${done.stderr.toString()}` };
}

/**
 * A copy of the working tree as it is (tracked and untracked files, uncommitted changes included, ignored files left
 * out) in `into`, sharing the checkout's node_modules.
 */
export async function copyOfCheckout(into: string): Promise<void> {
  const listed = Bun.spawnSync(["git", "ls-files", "-z", "-co", "--exclude-standard"], {
    cwd: ROOT,
    stdout: "pipe",
  });
  const files = listed.stdout
    .toString()
    .split("\0")
    .filter((file) => file !== "" && existsSync(join(ROOT, file)));
  for (const file of files) {
    const [from, to] = [join(ROOT, file), join(into, file)];
    await mkdir(dirname(to), { recursive: true });
    await ((await lstat(from)).isSymbolicLink() ? symlink(await readlink(from), to) : cp(from, to));
  }
  await symlink(join(ROOT, "node_modules"), join(into, "node_modules"));
}

/**
 * A build of the working tree as it is, uncommitted changes included, made in a copy under `into`: the checkout's own
 * `dist/` is left alone, so `bun run check` or a recording can run there at the same time. Gives its `dist/`.
 */
export async function buildHere(into: string): Promise<string> {
  await rm(into, { recursive: true, force: true });
  await copyOfCheckout(into);
  const built = run(["bun", "scripts/build.ts"], into);
  if (built.code !== 0) {
    throw new Error(`The build of the working tree failed:\n${built.out}`);
  }
  return join(into, "dist");
}

/**
 * A build of `ref` (a branch, a commit, `origin/main`) in a worktree of its own under `into`, which shares the
 * checkout's node_modules. Gives its `dist/` and the commit it is.
 */
export async function buildOf(
  ref: string,
  into: string,
): Promise<{ dist: string; commit: string }> {
  const commit = run(["git", "rev-parse", "--verify", `${ref}^{commit}`], ROOT);
  if (commit.code !== 0) {
    throw new Error(`No commit ${ref}: ${commit.out}`);
  }
  const sha = commit.out.trim();
  if (existsSync(into)) {
    run(["git", "worktree", "remove", "--force", into], ROOT);
    await rm(into, { recursive: true, force: true });
  }
  await mkdir(join(into, ".."), { recursive: true });
  const added = run(["git", "worktree", "add", "--detach", into, sha], ROOT);
  if (added.code !== 0) {
    throw new Error(`git worktree add failed:\n${added.out}`);
  }
  await symlink(join(ROOT, "node_modules"), join(into, "node_modules"));
  const built = run(["bun", "scripts/build.ts"], into);
  if (built.code !== 0) {
    throw new Error(`The build of ${ref} failed:\n${built.out}`);
  }
  return { dist: join(into, "dist"), commit: sha.slice(0, 7) };
}

/** Removes a worktree `buildOf` made. */
export async function dropBuild(into: string): Promise<void> {
  run(["git", "worktree", "remove", "--force", into], ROOT);
  await rm(into, { recursive: true, force: true });
}

export interface Recording {
  readonly scenario: string;
  readonly dist: string;
  readonly out: string;
  readonly mask: boolean;
  readonly timeoutMs: number;
}

/** Runs `bench/record.ts` for each recording, `parallel` at once; gives each one's exit code (124 on timeout). */
export async function recordAll(
  recordings: readonly Recording[],
  parallel: number,
  say: (line: string) => void = (line) => {
    console.log(line);
  },
): Promise<number[]> {
  const codes: number[] = Array.from({ length: recordings.length }, () => -1);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < recordings.length) {
      const index = next;
      next += 1;
      const one = recordings[index];
      if (one === undefined) {
        return;
      }
      const began = Date.now();
      const child = Bun.spawn(
        [
          "bun",
          join(ROOT, "bench/record.ts"),
          one.scenario,
          one.dist,
          one.out,
          one.mask ? "1" : "0",
        ],
        { cwd: ROOT, stdout: "ignore", stderr: "pipe" },
      );
      const timer = setTimeout(() => {
        child.kill();
      }, one.timeoutMs);
      const code = await child.exited;
      clearTimeout(timer);
      codes[index] = child.signalCode === null ? code : 124;
      const seconds = Math.round((Date.now() - began) / 1000);
      say(
        `  ${codes[index] === 0 ? "recorded" : codes[index] === 124 ? "TIMEOUT " : "FAILED  "} ${one.scenario} ${one.mask ? "masked" : "clear"} -> ${one.out} (${String(seconds)} s)`,
      );
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, lane));
  return codes;
}
