#!/usr/bin/env bun
// Builds the extension into dist/, the folder a browser loads unpacked and the one handed to testers.
// Usage: bun run build
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { manifest } from "../src/manifest.ts";

const root = join(import.meta.dir, "..");
const source = join(root, "src");
const output = join(root, "dist");

// The runtime promises the client's IT that it sends nothing over the network, and the extension CSP forbids
// evaluating strings: a dependency that brings either in fails the build here, before a browser refuses it.
const FORBIDDEN =
  /\b(?:eval|fetch|importScripts)\s*\(|\bnew\s+(?:Function|XMLHttpRequest|WebSocket|EventSource)\b|\bsendBeacon\b/u;

async function bundle(entry: string, format: "esm" | "iife"): Promise<void> {
  const result = await Bun.build({
    entrypoints: [join(source, `${entry}.ts`)],
    outdir: output,
    target: "browser",
    format,
    minify: false,
  });
  if (!result.success) {
    throw new AggregateError(result.logs, `${entry}.ts did not build.`);
  }
  const code = await Bun.file(join(output, `${entry}.js`)).text();
  const found = FORBIDDEN.exec(code);
  if (found !== null) {
    throw new Error(`dist/${entry}.js holds \`${found[0]}\`, which the runtime must not use.`);
  }
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await Promise.all([
  bundle("background", "esm"),
  bundle("popup", "esm"),
  // A manifest content script is a classic script: one file, no import.
  bundle("content", "iife"),
  Bun.write(join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`),
  cp(join(source, "popup.html"), join(output, "popup.html")),
  cp(join(source, "popup.css"), join(output, "popup.css")),
]);
console.log(`Built ${manifest.name} ${manifest.version} in ${output}.`);
