#!/usr/bin/env bun
// Builds the extension into dist/, the folder a browser loads unpacked and the one handed to testers.
// Usage: bun run build
import { cp, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import { manifestFor } from "../src/manifest.ts";
import { themeSheet } from "../src/theme/sheet.ts";
import { workerBuild } from "./worker-file.ts";

const root = join(import.meta.dir, "..");
const source = join(root, "src");
const output = join(root, "dist");

// The runtime promises that it sends nothing over the network (the README's Network), and the extension CSP forbids
// evaluating strings: a dependency that brings either in fails the build here, before a browser refuses it.
const FORBIDDEN =
  /\b(?:eval|fetch|importScripts)\s*\(|\bnew\s+(?:Function|XMLHttpRequest|WebSocket|EventSource)\b|\bsendBeacon\b/u;

// The content script runs in every frame of every page: no dependency, and no zod, which the service worker alone
// parses with (AGENTS.md). A module it imports that reaches either fails the build here.
const KEPT_FROM_PAGES = /^(?:node_modules\/|src\/zod\.ts$)/u;

// Each entry point's folder under src/; its bundle keeps the entry's name at the root of dist/.
const ENTRY_FOLDERS = {
  background: "worker",
  content: "recorder",
  popup: "pages",
  options: "pages",
} as const;

async function bundle(entry: keyof typeof ENTRY_FOLDERS, format: "esm" | "iife"): Promise<string> {
  const result = await Bun.build({
    entrypoints: [join(source, `${ENTRY_FOLDERS[entry]}/${entry}.ts`)],
    outdir: output,
    target: "browser",
    format,
    minify: false,
    metafile: true,
  });
  if (!result.success) {
    throw new AggregateError(result.logs, `${entry}.ts did not build.`);
  }
  if (result.metafile === undefined) {
    throw new Error(`${entry}.ts built without the list of its modules.`);
  }
  const kept = Object.keys(result.metafile.inputs).filter((input) => KEPT_FROM_PAGES.test(input));
  if (entry === "content" && kept.length > 0) {
    throw new Error(
      `content.js holds ${kept.join(", ")}: the content script must not import them.`,
    );
  }
  const code = await Bun.file(join(output, `${entry}.js`)).text();
  const found = FORBIDDEN.exec(code);
  if (found !== null) {
    throw new Error(`dist/${entry}.js holds \`${found[0]}\`, which the runtime must not use.`);
  }
  return code;
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const [worker] = await Promise.all([
  bundle("background", "esm"),
  bundle("popup", "esm"),
  bundle("options", "esm"),
  // A manifest content script is a classic script: one file, no import.
  bundle("content", "iife"),
  ...[
    "popup.html",
    "popup.css",
    "panel.html",
    "panel.css",
    "options.html",
    "options.css",
    "base.css",
  ].map((file) => cp(join(source, "pages", file), join(output, file))),
  // The theme the pages load first, from src/theme/palette.ts, and its fonts with their licences.
  Bun.write(
    join(output, "theme.css"),
    themeSheet((file) => `fonts/${file}`),
  ),
  cp(join(source, "theme", "fonts"), join(output, "fonts"), { recursive: true }),
]);
const build = workerBuild(worker);
await rename(join(output, "background.js"), join(output, build.file));
const manifest = manifestFor(build);
await Bun.write(join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Built ${manifest.name} ${manifest.version} in ${output}.`);
