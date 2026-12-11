#!/usr/bin/env bun
// The release, and the check a pull request passes before it.
//   bun run release check-pr [--base REF] [--head REF]
//     Builds both commits and compares what they write: a build that changes needs a fragment under
//     release-notes.d/, and VERSION stays the base's. The base defaults to where HEAD leaves origin/main.
//   bun run release prepare --out DIR
//     In a worktree of HEAD under DIR: sets VERSION, removes the fragments and commits that as the release commit,
//     builds it, zips dist/ and checks the zip's manifest. Writes DIR/notes.md and DIR/stepcapture-<version>.zip, and
//     prints version, commit, notes and zip as `key=value` lines (appended to $GITHUB_OUTPUT when set). Neither tags
//     nor pushes: the workflow does, after it.
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { zipParts } from "../src/export/zip.ts";
import { readZip } from "./read-zip.ts";
import {
  changedFiles,
  checkManifest,
  FRAGMENTS,
  fragmentFiles,
  parseFragment,
  pullRequestProblems,
  releaseNotes,
  releasedVersions,
  releaseVersion,
  sourceVersion,
  withVersion,
} from "./release-notes.ts";

const ROOT = join(import.meta.dir, "..");
const MANIFEST = "src/manifest.ts";
const USAGE =
  "Usage: bun run release check-pr [--base REF] [--head REF] | bun run release prepare --out DIR";

function gitRaw(args: readonly string[], cwd = ROOT): string {
  const done = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (done.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed:\n${done.stderr.toString()}`);
  }
  return done.stdout.toString();
}

function git(args: readonly string[], cwd = ROOT): string {
  return gitRaw(args, cwd).trim();
}

function paths(args: readonly string[]): string[] {
  return gitRaw([...args.slice(0, 1), "-z", ...args.slice(1)])
    .split("\0")
    .filter((path) => path !== "");
}

function run(command: readonly string[], cwd: string): void {
  const done = Bun.spawnSync([...command], { cwd, stdout: "inherit", stderr: "inherit" });
  if (done.exitCode !== 0) {
    throw new Error(`${command.join(" ")} failed in ${cwd}.`);
  }
}

async function filesOf(dir: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const name of (await readdir(dir, { recursive: true, withFileTypes: true })).filter(
    (entry) => entry.isFile(),
  )) {
    const path = join(name.parentPath, name.name);
    files.set(
      path.slice(dir.length + 1),
      new Bun.CryptoHasher("sha256").update(await Bun.file(path).bytes()).digest("hex"),
    );
  }
  return files;
}

/** A worktree of `commit` at `into`, with its own install from its own lockfile, built. Gives its `dist/`. */
async function buildOf(commit: string, into: string): Promise<string> {
  await dropWorktree(into);
  git(["worktree", "add", "--detach", into, commit]);
  run(["bun", "install", "--frozen-lockfile"], into);
  run(["bun", "scripts/build.ts"], into);
  return join(into, "dist");
}

async function dropWorktree(path: string): Promise<void> {
  if (existsSync(path)) {
    git(["worktree", "remove", "--force", path]);
  }
  await rm(path, { recursive: true, force: true });
  git(["worktree", "prune"]);
}

async function checkPullRequest(base: string, head: string, scratch: string): Promise<void> {
  const [baseCommit, headCommit] = [
    git(["rev-parse", `${base}^{commit}`]),
    git(["rev-parse", `${head}^{commit}`]),
  ];
  // Sibling folders, each with its own node_modules: the module paths a bundle names are the same in both.
  const [baseBuild, headBuild] = [join(scratch, "base"), join(scratch, "head")];
  try {
    const [before, after] = [
      await buildOf(baseCommit, baseBuild),
      await buildOf(headCommit, headBuild),
    ];
    const fragments = fragmentFiles(
      paths(["ls-tree", "-r", "--name-only", headCommit, "--", FRAGMENTS]),
    );
    for (const file of fragments) {
      parseFragment(file, gitRaw(["show", `${headCommit}:${file}`]));
    }
    const added = fragmentFiles(
      paths(["diff", "--name-only", "--diff-filter=A", baseCommit, headCommit, "--", FRAGMENTS]),
    );
    const problems = pullRequestProblems({
      baseVersion: sourceVersion(gitRaw(["show", `${baseCommit}:${MANIFEST}`])),
      headVersion: sourceVersion(gitRaw(["show", `${headCommit}:${MANIFEST}`])),
      changed: changedFiles(await filesOf(before), await filesOf(after)),
      added,
    });
    if (problems.length > 0) {
      throw new Error(problems.join("\n"));
    }
    console.log(
      `ok: ${baseCommit.slice(0, 7)}..${headCommit.slice(0, 7)} ${added.length > 0 ? `adds ${added.join(", ")}` : "leaves the build as it is"}.`,
    );
  } finally {
    await dropWorktree(baseBuild);
    await dropWorktree(headBuild);
  }
}

async function fragmentsIn(tree: string): Promise<ReturnType<typeof parseFragment>[]> {
  const dir = join(tree, FRAGMENTS);
  if (!existsSync(dir)) {
    return [];
  }
  const files = fragmentFiles(
    (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter((entry) => !entry.isDirectory())
      .map((entry) => join(entry.parentPath, entry.name).slice(tree.length + 1)),
  );
  return Promise.all(
    files.map(async (file) => parseFragment(file, await Bun.file(join(tree, file)).text())),
  );
}

// Local and on origin: a tag pushed since the checkout still counts.
function tags(): string[] {
  const remote = git(["ls-remote", "--tags", "--refs", "origin", "v*"])
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.replace(/^.*\trefs\/tags\//u, ""));
  return [...new Set([...git(["tag", "--list", "v*"]).split("\n"), ...remote])].filter(
    (tag) => tag !== "",
  );
}

async function zipDist(dist: string, modified: Date): Promise<Uint8Array<ArrayBuffer>[]> {
  const names = (await readdir(dist, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dist.length + 1))
    .toSorted();
  const entries = await Promise.all(
    names.map(async (name) => ({
      name,
      data: new Uint8Array(await Bun.file(join(dist, name)).arrayBuffer()),
    })),
  );
  return zipParts(entries, modified);
}

async function prepare(out: string): Promise<void> {
  if (existsSync(out) && (await readdir(out)).length > 0) {
    throw new Error(`${out} is not empty: give prepare a new or empty folder.`);
  }
  const tree = join(out, "tree");
  await mkdir(out, { recursive: true });
  git(["worktree", "prune"]);
  git(["worktree", "add", "--detach", tree, "HEAD"]);
  const fragments = await fragmentsIn(tree);
  const source = await Bun.file(join(tree, MANIFEST)).text();
  const known = tags();
  const version = releaseVersion(sourceVersion(source), known, fragments);
  const previous = releasedVersions(known).at(-1);
  const notes = join(out, "notes.md");
  await Bun.write(notes, `${releaseNotes(previous, fragments)}\n`);

  await Bun.write(join(tree, MANIFEST), withVersion(source, version));
  git(["rm", "--quiet", ...fragments.map((fragment) => fragment.file)], tree);
  git(["add", MANIFEST], tree);
  git(["commit", "--quiet", "--message", `release: ${version}`], tree);
  const commit = git(["rev-parse", "HEAD"], tree);

  // Its own install, not the checkout's node_modules by a link: the bundle names the path it read each module from.
  run(["bun", "install", "--frozen-lockfile"], tree);
  run(["bun", "scripts/build.ts"], tree);
  const zip = join(out, `stepcapture-${version}.zip`);
  const committed = new Date(Number(git(["log", "-1", "--format=%ct"], tree)) * 1000);
  await Bun.write(zip, new Blob(await zipDist(join(tree, "dist"), committed)));

  const manifest = readZip(await Bun.file(zip).bytes()).get("manifest.json");
  if (manifest === undefined) {
    throw new Error(`${zip} holds no manifest.json at its root.`);
  }
  checkManifest(
    new TextDecoder().decode(manifest),
    sourceVersion(await Bun.file(join(tree, MANIFEST)).text()),
  );

  const outputs = `version=${version}\ncommit=${commit}\nnotes=${notes}\nzip=${zip}\n`;
  process.stdout.write(outputs);
  const githubOutput = process.env["GITHUB_OUTPUT"];
  if (githubOutput !== undefined) {
    await appendFile(githubOutput, outputs);
  }
}

const { positionals, values } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: { base: { type: "string" }, head: { type: "string" }, out: { type: "string" } },
});
const [command] = positionals;
try {
  if (command === "check-pr") {
    const head = values.head ?? "HEAD";
    const base = values.base ?? git(["merge-base", "origin/main", head]);
    // Not under node_modules/: Bun refuses to run the build's macro (`src/theme/font-data.js`) from there.
    const scratch = join(process.env["RUNNER_TEMP"] ?? tmpdir(), "release-check");
    await mkdir(scratch, { recursive: true });
    await checkPullRequest(base, head, scratch);
  } else if (command === "prepare" && values.out !== undefined) {
    await prepare(values.out);
  } else {
    console.error(USAGE);
    process.exit(2);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
