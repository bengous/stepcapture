// The verification bench: `bun run bench <command>`. What each command proves and when to run it is in the
// verify-stepcapture skill (`.agents/skills/verify-stepcapture/bench.md`).
//
//   list                         the scenarios, what each catches, and the e2e check that already holds part of it
//   serve [port]                 serves the trap pages, to open one in a browser
//   leaks   [--only S] [--dist D] [--out O] [--parallel N]
//                                records each scenario masked with one build (the working tree's, built in a copy) and
//                                reports what shows that must not: LEAK, OVER-MASKED, SHORT
//   compare [--base REF] [--head REF] [--only S] [--mask on|off|both] [--no-noise] [--out O] [--parallel N] [--reuse]
//                                builds main (or REF) and the working tree (or REF), records the scenarios with both,
//                                masked and not, and reports what differs: text, locators, secrets, covers;
//                                --reuse judges the recordings an earlier run left in --out again
//   mutate  FILE.ts | --file F --from TEXT --to TEXT --check C [--check C...] [--name N]
//                                applies each mutation, rebuilds dist/, runs its checks, says RED or GREEN, restores
//
// S is `traps` (the default), `sites`, `all` or ids separated by commas. Exit code 1 when something is found.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { compare } from "./compare.ts";
import { leaks } from "./leaks.ts";
import { mutate } from "./mutate.ts";
import { buildHere } from "./runs.ts";
import { chosen, scenarios } from "./scenarios.ts";
import { startTraps } from "./traps/server.ts";

const [command = "help", ...rest] = process.argv.slice(2);

/** The value after `--name`, or `fallback`; every value when `many`. */
function option(name: string, fallback: string): string {
  const at = rest.indexOf(`--${name}`);
  return at === -1 ? fallback : (rest[at + 1] ?? fallback);
}
const flag = (name: string): boolean => rest.includes(`--${name}`);
const out = async (prefix: string): Promise<string> =>
  resolve(option("out", await mkdtemp(join(tmpdir(), `bench-${prefix}-`))));
const parallel = Number(option("parallel", "3"));

switch (command) {
  case "list": {
    for (const one of scenarios) {
      console.log(`${one.id} (${one.where}, ${one.start})\n  ${one.catches}`);
      if (one.alsoIn !== undefined) {
        console.log(`  also held by: ${one.alsoIn}`);
      }
    }
    break;
  }
  case "serve": {
    const { origin } = startTraps(Number(rest[0] ?? "0"));
    console.log(
      `Trap pages on ${origin}: ${scenarios
        .filter(({ where }) => where === "trap")
        .map(({ start }) => start)
        .join(" ")}`,
    );
    break;
  }
  case "leaks": {
    const folder = await out("leaks");
    const dist = flag("dist")
      ? resolve(option("dist", "dist"))
      : await buildHere(join(folder, "build"));
    const verdicts = await leaks(chosen(option("only", "traps")), dist, folder, parallel);
    if (!flag("dist")) {
      await rm(join(folder, "build"), { recursive: true, force: true });
    }
    for (const verdict of verdicts) {
      console.log(`${verdict.passed ? "ok  " : "FAIL"} ${verdict.scenario}`);
      for (const line of verdict.lines) {
        console.log(`     ${line}`);
      }
    }
    console.log(`\nRecordings in ${folder}`);
    process.exitCode = verdicts.every(({ passed }) => passed) ? 0 : 1;
    break;
  }
  case "compare": {
    process.exitCode = await compare({
      base: option("base", "origin/main"),
      head: option("head", ""),
      scenarios: chosen(option("only", "traps")),
      mask: option("mask", "both"),
      noise: !flag("no-noise"),
      out: await out("compare"),
      parallel,
      reuse: flag("reuse"),
    });
    break;
  }
  case "mutate": {
    process.exitCode = await mutate(rest);
    break;
  }
  default: {
    const usage = await Bun.file(import.meta.path).text();
    console.log(
      usage
        .split("\n")
        .filter((line) => line.startsWith("//"))
        .map((line) => line.slice(3))
        .join("\n"),
    );
  }
}
