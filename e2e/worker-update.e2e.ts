#!/usr/bin/env bun
// Checks that an extension replaced in its folder runs its new service worker at the browser's next launch, which
// rests on the file name and the version the build derives from the worker's code (`scripts/worker-file.ts`).
// Usage: bun run test:e2e
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { workerBuild } from "../scripts/worker-file.ts";
import { manifestFor } from "../src/manifest.ts";
import { launch } from "./kit.ts";

const ManifestSchema = z.looseObject({
  version: z.string(),
  background: z.looseObject({ service_worker: z.string() }),
});

const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

/** Whether the browser stored the worker's registration in the profile: closed before that, it registers it anew. */
async function registrationStored(profile: string, workerFile: string): Promise<boolean> {
  const database = join(profile, "Default", "Service Worker", "Database");
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const logs = (await readdir(database).catch(() => [])).filter((entry) =>
      entry.endsWith(".log"),
    );
    const contents = await Promise.all(logs.map((log) => Bun.file(join(database, log)).text()));
    if (contents.some((content) => content.includes(workerFile))) {
      return true;
    }
    await Bun.sleep(200);
  }
  return false;
}

const installed = await mkdtemp(join(tmpdir(), "stepcapture-installed-"));
await cp(join(import.meta.dir, "../dist"), installed, { recursive: true });
const manifestFile = join(installed, "manifest.json");
const manifest = ManifestSchema.parse(await Bun.file(manifestFile).json());
const firstFile = manifest.background.service_worker;
const firstCode = await Bun.file(join(installed, firstFile)).text();
const firstBuild = workerBuild(firstCode);
check(
  "the build names the worker file and numbers the version by the worker's code",
  firstFile === firstBuild.file && manifest.version.endsWith(`.${String(firstBuild.number)}`),
  `${firstFile}, version ${manifest.version}`,
);

const first = await launch({ headless: true, extension: installed });
try {
  check(
    "the browser keeps the installed worker's registration in its profile",
    first.worker.url().endsWith(`/${firstFile}`) &&
      (await registrationStored(first.profile, firstFile)),
    first.worker.url(),
  );
} finally {
  await first.context.close();
}

const nextCode = `${firstCode}\nglobalThis.replacedWorker = true;\n`;
const nextBuild = workerBuild(nextCode);
if (nextBuild.file !== firstFile) {
  await rm(join(installed, firstFile));
}
await Bun.write(join(installed, nextBuild.file), nextCode);
await Bun.write(manifestFile, JSON.stringify(manifestFor(nextBuild)));

const replaced = "an extension replaced in its folder runs its new worker at the next launch";
try {
  const second = await launch({ headless: true, extension: installed, profile: first.profile });
  check(
    replaced,
    await second.worker.evaluate(() => "replacedWorker" in globalThis),
    second.worker.url(),
  );
  await second.context.close();
} catch (error) {
  check(replaced, false, `No service worker started: ${String(error)}`);
}
await rm(first.profile, { recursive: true, force: true });
await rm(installed, { recursive: true, force: true });

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
}
// A launch that found no worker leaves its browser open: the exit closes it.
process.exit(failures.length > 0 ? 1 : 0);
