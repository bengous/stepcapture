// A recording on a page the extension's authors did not write. The demo pages of `e2e/kit.ts` come from the same
// hands as the code and agree with it; a third-party page does not. `record` launches Chromium with a build of the
// extension, starts a recording through the real toolbar popup, runs the scenario on the page, stops, exports
// through the popup and leaves the export extracted in `out`, to be read against what the page really holds.
//
//   import { record } from "/abs/checkout/e2e/site.ts";
//   await record({ mask: true, out: "/abs/dir", startUrl: "https://the-internet.herokuapp.com/login", name: "Login",
//     scenario: async ({ page, settled }) => { await page.locator("#username").click(); … await settled(); } });
//
// The caller is a file of its own, anywhere, run with `bun FILE.ts` after `bun run build`: `e2e/site-check.ts` is
// one, whole. `out` then holds steps.md, steps.json, the screenshots, popup-lines.txt (the popup's step list) and card-*.md
// for each card copied with `copyCard`. The page's host must be one the session may reach (`AGENTS.md`). Not part of
// `bun run check`: a third-party page changes without notice.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Locator, Page } from "playwright";

import { launch, popupDriver, readExport } from "./kit.ts";

export interface SiteTools {
  readonly page: Page;
  /** Waits until no new step has reached the recording for about two seconds. Call it after a burst of actions. */
  readonly settled: () => Promise<void>;
  /** How many steps the recording holds now. */
  readonly stepCount: () => Promise<number>;
  /**
   * The steps the recording holds now, as stored (`src/export/session.ts`): to evaluate a step's XPath candidates on the
   * page while it is still the page they were counted on.
   */
  readonly steps: () => Promise<unknown[]>;
  /**
   * Copies the card of `target` as the copy shortcut then a click on the element do, and writes it to
   * `out/card-<label>.md`. Gives the card's text, "" when the page gave none within 5 s.
   */
  readonly copyCard: (target: Locator, label: string) => Promise<string>;
}

export interface SiteRun {
  /** The unpacked extension to load, the build by default: another build compares two versions on one page. */
  readonly dist?: string;
  /** The popup's "Masquer toutes les valeurs saisies" box. */
  readonly mask: boolean;
  /** Absolute folder, emptied first. */
  readonly out: string;
  readonly startUrl: string;
  /** The scenario's name, typed in the popup. */
  readonly name: string;
  readonly scenario: (tools: SiteTools) => Promise<void>;
}

export async function record({
  dist,
  mask,
  out,
  startUrl,
  name,
  scenario,
}: SiteRun): Promise<void> {
  const { context, worker, port, profile } = await launch({
    headless: true,
    ...(dist === undefined ? {} : { extension: dist }),
  });
  const popup = popupDriver(worker, port);
  const stepCount = (): Promise<number> =>
    worker.evaluate(async () => {
      const { session } = await chrome.storage.local.get<{ session?: { steps: unknown[] } }>(
        "session",
      );
      return session?.steps.length ?? 0;
    });
  const steps = (): Promise<unknown[]> =>
    worker.evaluate(async () => {
      const { session } = await chrome.storage.local.get<{ session?: { steps: unknown[] } }>(
        "session",
      );
      return session?.steps ?? [];
    });
  const settled = async (): Promise<void> => {
    let count = -1;
    for (let quiet = 0; quiet < 3;) {
      await Bun.sleep(700);
      const now = await stepCount();
      quiet = now === count ? quiet + 1 : 0;
      count = now;
    }
  };
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  try {
    const page = await context.newPage();
    await page.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.bringToFront();
    await popup.open();
    await popup.run(`document.querySelector('#mask').checked = ${String(mask)}, 1`);
    await popup.start(name);
    // The first step in the store, not the popup's words: the bench records main's build with this kit too.
    for (let tries = 0; (await stepCount()) === 0; tries += 1) {
      if (tries === 50) {
        throw new Error("the recording never got its first step");
      }
      await Bun.sleep(200);
    }
    await settled();

    const copyCard = async (target: Locator, label: string): Promise<string> => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"], {
        origin: new URL(page.url()).origin,
      });
      await page.evaluate(() => navigator.clipboard.writeText("")).catch(() => "");
      await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (tab?.id !== undefined) {
          await chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 }).catch(() => "");
        }
      });
      await Bun.sleep(300);
      await target.click();
      let card = "";
      for (let attempt = 0; attempt < 50 && !card.startsWith("## Element:"); attempt += 1) {
        await Bun.sleep(100);
        card = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
      }
      // A second click right after would be read as the rest of the pointing gesture.
      await Bun.sleep(800);
      await writeFile(join(out, `card-${label}.md`), card);
      return card.startsWith("## Element:") ? card : "";
    };

    await scenario({ page, settled, stepCount, steps, copyCard });
    await settled();

    await page.bringToFront();
    await popup.open();
    await popup.waitText("#summary", (text) => text.includes("étape"));
    const lines = String(
      await popup.run(
        `[...document.querySelectorAll('#steps li')].map((line) => line.innerText.replaceAll('\\n', ' · ')).join('\\n')`,
      ),
    );
    await writeFile(join(out, "popup-lines.txt"), lines);
    await popup.click("#stop");
    await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
    await popup.click("#export");
    let zip = "";
    for (let attempt = 0; attempt < 150 && zip === ""; attempt += 1) {
      await Bun.sleep(200);
      const [last] = await worker.evaluate(async () =>
        (await chrome.downloads.search({ orderBy: ["-startTime"], limit: 1 })).map(
          ({ filename, state }) => ({ filename, state }),
        ),
      );
      zip = last?.state === "complete" ? last.filename : "";
    }
    if (zip === "") {
      throw new Error("The export did not complete.");
    }
    for (const [file, data] of (await readExport(zip)).entries) {
      await writeFile(join(out, file), data);
    }
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
}
