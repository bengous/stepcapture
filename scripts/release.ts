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
import { join } from "node:path";
import { parseArgs } from "node:util";

import { buildOf, dropBuild } from "../bench/runs.ts";
import { zipParts } from "../src/export/zip.ts";
import { readZip } from "./read-zip.ts";
import {
  changedFiles,
  checkManifest,
  FRAGMENTS,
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

function git(args: readonly string[], cwd = ROOT): string {
  const done = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (done.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed:\n${done.stderr.toString()}`);
  }
  return done.stdout.toString().trim();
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

async function checkPullRequest(base: string, head: string, scratch: string): Promise<void> {
  const [baseCommit, headCommit] = [
    git(["rev-parse", `${base}^{commit}`]),
    git(["rev-parse", `${head}^{commit}`]),
  ];
  // Both builds share the checkout's node_modules from sibling folders, so the paths a bundle names are the same.
  const [baseBuild, headBuild] = [join(scratch, "base"), join(scratch, "head")];
  try {
    const [before, after] = [
      await buildOf(baseCommit, baseBuild),
      await buildOf(headCommit, headBuild),
    ];
    const added = git([
      "diff",
      "--name-only",
      "--diff-filter=A",
      baseCommit,
      headCommit,
      "--",
      FRAGMENTS,
    ])
      .split("\n")
      .filter((file) => file !== "");
    const fragments = git(["ls-tree", "--name-only", headCommit, "--", `${FRAGMENTS}/`]).split(
      "\n",
    );
    for (const file of fragments.filter((path) => path.endsWith(".md"))) {
      parseFragment(file, git(["show", `${headCommit}:${file}`]));
    }
    const problems = pullRequestProblems({
      baseVersion: sourceVersion(git(["show", `${baseCommit}:${MANIFEST}`])),
      headVersion: sourceVersion(git(["show", `${headCommit}:${MANIFEST}`])),
      changed: changedFiles(await filesOf(before.dist), await filesOf(after.dist)),
      added,
    });
    if (problems.length > 0) {
      throw new Error(problems.join("\n"));
    }
    console.log(
      `ok: ${before.commit}..${after.commit} ${added.length > 0 ? `adds ${added.join(", ")}` : "leaves the build as it is"}.`,
    );
  } finally {
    await dropBuild(baseBuild);
    await dropBuild(headBuild);
  }
}

/** The fragments of the commit checked out in `tree`, by file name. */
async function fragmentsIn(tree: string): Promise<ReturnType<typeof parseFragment>[]> {
  const dir = join(tree, FRAGMENTS);
  if (!existsSync(dir)) {
    return [];
  }
  const names = (await readdir(dir)).filter((name) => name.endsWith(".md")).toSorted();
  return Promise.all(
    names.map(async (name) =>
      parseFragment(`${FRAGMENTS}/${name}`, await Bun.file(join(dir, name)).text()),
    ),
  );
}

/** The `v*` tags, local and on origin: a tag pushed since the checkout still counts. */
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
  const tree = join(out, "tree");
  if (existsSync(tree)) {
    git(["worktree", "remove", "--force", tree]);
  }
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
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
    const scratch = join(
      process.env["RUNNER_TEMP"] ?? join(ROOT, "node_modules", ".cache"),
      "release-check",
    );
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
