// One recording of one scenario with one build, in a process of its own so that a page that hangs or a browser that
// crashes costs that recording only. `compare`, `leaks` and `mutate` start it; it can be run alone to look at one:
//   bun bench/record.ts <scenario> <dist folder> <out folder> <mask 0|1>
// `out` then holds what `record` in `e2e/site.ts` leaves (steps.md, steps.json, the images, popup-lines.txt), plus
// xpaths.txt (each `act`'s steps, their first XPath evaluated on the live page) and run.json (time, error).
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { Locator, Page } from "playwright";

import { record } from "../e2e/site.ts";
import type { BenchTools } from "./scenario.ts";
import { chosen } from "./scenarios.ts";
import { startTraps } from "./traps/server.ts";

interface StoredStep {
  readonly kind?: string;
  readonly frameUrl?: string | null;
  readonly target?: {
    readonly description?: { readonly role?: string; readonly name?: string };
    readonly xpaths?: readonly { readonly xpath: string; readonly basis: string }[];
  } | null;
}

/**
 * Where the first XPath of a step leads, for the element tagged `label`: `exact` (that element), `centre` (another
 * one whose centre lands on it or on the small drawing around it, as a replay's click would), `inside` (an element
 * inside it), `around` (one around it whose centre misses it), `other`, `many` (more than one), `gone` (none: the
 * page changed after the action).
 */
function verdict(page: Page, label: string, xpath: string): Promise<string> {
  return page
    .evaluate(
      ({ tag, path }) => {
        const tagged = (window as unknown as { benchTagged?: Record<string, Element> })
          .benchTagged?.[tag];
        const found = document.evaluate(
          path,
          document,
          null,
          XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
          null,
        );
        if (found.snapshotLength !== 1) {
          return found.snapshotLength === 0 ? "gone" : "many";
        }
        const element = found.snapshotItem(0);
        if (tagged === undefined || !(element instanceof Element)) {
          return "other";
        }
        if (element === tagged) {
          return "exact";
        }
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function alone
        const area = (one: Element): number =>
          one.getBoundingClientRect().width * one.getBoundingClientRect().height;
        // The centre lands on the element clicked, in it, or on the small drawing around it (an icon's svg).
        if (
          hit !== null &&
          (hit === tagged ||
            tagged.contains(hit) ||
            (hit.contains(tagged) &&
              element.contains(hit) &&
              area(hit) <= 4 * Math.max(area(tagged), 1)))
        ) {
          return "centre";
        }
        return tagged.contains(element) ? "inside" : element.contains(tagged) ? "around" : "other";
      },
      { tag: label, path: xpath },
    )
    .catch((error: unknown) => `error ${String(error).split("\n")[0] ?? ""}`);
}

/** Waits until the step count has not moved for `times` reads 400 ms apart, and gives it. */
async function quiet(count: () => Promise<number>, times: number): Promise<number> {
  let last = await count();
  for (let still = 0; still < times;) {
    await Bun.sleep(400);
    const now = await count();
    still = now === last ? still + 1 : 0;
    last = now;
  }
  return last;
}

const [id, dist, out, mask] = process.argv.slice(2);
if (id === undefined || dist === undefined || out === undefined || mask === undefined) {
  console.error("Usage: bun bench/record.ts <scenario> <dist> <out> <mask 0|1>");
  process.exit(2);
}
const [scenario] = chosen(id);
if (scenario === undefined) {
  process.exit(2);
}
const traps = scenario.where === "trap" ? startTraps() : null;
const startUrl = traps === null ? scenario.start : `${traps.origin}${scenario.start}`;
const lines: string[] = [];
const began = Date.now();
let error = "";
try {
  await record({
    dist: resolve(dist),
    mask: mask === "1",
    out: resolve(out),
    startUrl,
    name: `bench ${scenario.id}`,
    scenario: async (tools) => {
      const act = async (
        label: string,
        target: Locator,
        how: (one: Locator) => Promise<void> = (one) => one.click(),
      ): Promise<void> => {
        await target.evaluate((element, tag) => {
          const holder = window as unknown as { benchTagged?: Record<string, Element> };
          holder.benchTagged = { ...holder.benchTagged, [tag]: element };
        }, label);
        // The steps of what came before (a field left, a capture) arrive first, then the action's.
        const before = await quiet(tools.stepCount, 2);
        await how(target);
        for (let wait = 0; wait < 33 && (await tools.stepCount()) <= before; wait += 1) {
          await Bun.sleep(150);
        }
        await quiet(tools.stepCount, 2);
        const made = ((await tools.steps()) as StoredStep[]).slice(before);
        if (made.length === 0) {
          lines.push(`${label}\tno step`);
        }
        for (const step of made) {
          const first = step.target?.xpaths?.[0];
          const what = `${step.kind ?? "?"} ${step.target?.description?.role ?? ""} "${step.target?.description?.name ?? ""}"`;
          const where =
            first === undefined || (step.frameUrl ?? null) !== null
              ? "not evaluated"
              : `${await verdict(tools.page, label, first.xpath)}\t${first.basis}\t${first.xpath}`;
          lines.push(`${label}\t${what}\t${where}`);
        }
      };
      const bench: BenchTools = { ...tools, act };
      await scenario.run(bench);
    },
  });
} catch (thrown) {
  error = String(thrown instanceof Error ? (thrown.stack ?? thrown.message) : thrown);
} finally {
  await traps?.server.stop(true);
}
await writeFile(
  join(resolve(out), "xpaths.txt"),
  lines.length === 0 ? "" : `${lines.join("\n")}\n`,
).catch(() => null);
await writeFile(
  join(resolve(out), "run.json"),
  `${JSON.stringify({ scenario: scenario.id, mask: mask === "1", dist: resolve(dist), ms: Date.now() - began, error }, null, 2)}\n`,
).catch(() => null);
if (error !== "") {
  console.error(error);
  process.exit(1);
}
