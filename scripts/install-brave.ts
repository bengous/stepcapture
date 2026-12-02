#!/usr/bin/env bun
// Builds the extension as pushed on `origin/main` and installs it in the directory Brave loads with --load-extension.
// Usage: bun run install:brave
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

const REF = "origin/main";
const installDir = join(homedir(), ".local/share/stepcapture");
const repo = join(import.meta.dir, "..");

async function manifestOf(dir: string): Promise<string | undefined> {
  const file = Bun.file(join(dir, "manifest.json"));
  return (await file.exists()) ? file.text() : undefined;
}

await $`git -C ${repo} fetch --quiet origin main`;
const commit = (await $`git -C ${repo} rev-parse --short ${REF}`.text()).trim();
const checkout = await mkdtemp(join(tmpdir(), "stepcapture-install-"));
try {
  await $`git -C ${repo} archive --format=tar ${REF} | tar -x -C ${checkout}`;
  await $`bun install --frozen-lockfile --production`.cwd(checkout).quiet();
  await $`bun scripts/build.ts`.cwd(checkout).quiet();

  const staging = `${installDir}.new`;
  const previous = `${installDir}.old`;
  await rm(staging, { recursive: true, force: true });
  await mkdir(join(installDir, ".."), { recursive: true });
  await rename(join(checkout, "dist"), staging).catch(async () => {
    // The temporary folder may sit on another filesystem, where a rename cannot reach.
    await $`cp -r ${join(checkout, "dist")} ${staging}`;
  });

  const before = await manifestOf(installDir);
  const after = await manifestOf(staging);
  if (after === undefined) {
    throw new Error(`The build of ${REF} has no manifest.json.`);
  }
  await rm(previous, { recursive: true, force: true });
  if (before !== undefined) {
    await rename(installDir, previous);
  }
  await rename(staging, installDir);
  await rm(previous, { recursive: true, force: true });
  if (before === undefined) {
    // The dotfiles template adds an extension directory to Brave's --load-extension flag only once it exists.
    await $`chezmoi apply ${join(homedir(), ".config/brave-flags.conf")}`;
  }

  console.log(`Installed ${REF} (${commit}) in ${installDir}.`);
  if (before === undefined) {
    console.log("First install: Brave loads it at its next launch (brave-restart).");
  } else if (before === after) {
    console.log("Manifest unchanged: Brave uses the new popup at its next opening.");
  } else {
    console.log("Manifest changed: Brave applies it at its next launch (brave-restart).");
  }
} finally {
  await rm(checkout, { recursive: true, force: true });
}
