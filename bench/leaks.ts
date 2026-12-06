// `bun run bench leaks`: records each scenario masked with one build and says, without any other build to compare
// with, whether a secret shows, what the mask hid that it should not, and whether the recording stopped short.
// It is the bench's absolute check, and the one `mutate` runs as `trap:<id>`.
import { join } from "node:path";

import { hidden, readRun, shown } from "./exports.ts";
import { recordAll } from "./runs.ts";
import type { Scenario } from "./scenario.ts";

export interface Verdict {
  readonly scenario: string;
  readonly passed: boolean;
  readonly lines: readonly string[];
}

/** Reads one masked recording of `scenario` in `dir` against what it must and must not show. */
export async function judge(scenario: Scenario, dir: string): Promise<Verdict> {
  const run = await readRun(dir);
  const lines: string[] = [];
  if (run.error !== "") {
    lines.push(`FAIL recording: ${run.error.split("\n")[0] ?? ""}`);
  }
  for (const one of shown(run, scenario)) {
    lines.push(
      one.known === ""
        ? `LEAK "${one.secret}" in ${one.where}`
        : `known "${one.secret}" in ${one.where}: ${one.known}`,
    );
  }
  for (const text of hidden(run, scenario)) {
    lines.push(`OVER-MASKED "${text}" is missing from steps.md`);
  }
  if (scenario.minSteps !== undefined && run.steps < scenario.minSteps) {
    lines.push(
      `SHORT ${String(run.steps)} steps, at least ${String(scenario.minSteps)} expected: the recorder stopped?`,
    );
  }
  return {
    scenario: scenario.id,
    passed: !lines.some((line) => /^(?:FAIL|LEAK|OVER|SHORT)/u.test(line)),
    lines,
  };
}

export async function leaks(
  scenarios: readonly Scenario[],
  dist: string,
  out: string,
  parallel: number,
): Promise<Verdict[]> {
  await recordAll(
    scenarios.map((scenario) => ({
      scenario: scenario.id,
      dist,
      out: join(out, scenario.id),
      mask: true,
      timeoutMs: scenario.where === "trap" ? 240_000 : 360_000,
    })),
    parallel,
  );
  return Promise.all(scenarios.map((scenario) => judge(scenario, join(out, scenario.id))));
}
