// What each headless check file does around its checks: one `ok` or `FAIL` line per check and an answer by the exit
// code, a wait for a state, the recording the service worker stores, the export it downloads and its replay, and an
// element card copied.
import { join } from "node:path";

import type { Page, Worker } from "playwright";

import { SessionSchema } from "../src/export/session.ts";
import type { Session } from "../src/export/session.ts";
import { readExport } from "./kit.ts";
import type { ExportZip, PopupDriver } from "./kit.ts";

/** The last line `finish` prints: how many checks passed and failed, as the file counted them. */
export const endedLine = (ok: number, failed: number): string =>
  `ended: ${String(ok)} ok, ${String(failed)} FAIL`;

/**
 * The checks of a file: `check` prints `ok` or `FAIL` and, on a failure, its detail; `finish` prints `endedLine` and
 * ends the process, with exit code 1 if any failed. `scripts/e2e.ts` counts those lines and reads that one (`verdict`
 * there): a file that ends before `finish`, or whose count differs from its lines, fails.
 */
export function checks(): {
  check: (name: string, passed: boolean, detail?: string) => void;
  finish: () => never;
} {
  const failures: string[] = [];
  let passes = 0;
  return {
    check: (name, passed, detail = "") => {
      passes += passed ? 1 : 0;
      console.log(
        `${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`,
      );
      if (!passed) {
        failures.push(name);
      }
    },
    finish: () => {
      console.log(`\n${endedLine(passes, failures.length)}`);
      process.exit(failures.length > 0 ? 1 : 0);
    },
  };
}

/** Whether `test` holds within `tries` times `everyMs`; when it never does, says what was waited for. */
export async function until(
  what: string,
  test: () => Promise<boolean>,
  tries = 50,
  everyMs = 100,
): Promise<boolean> {
  for (let tried = 0; tried < tries; tried += 1) {
    if (await test()) {
      return true;
    }
    await Bun.sleep(everyMs);
  }
  console.log(`(waited for ${what} in vain)`);
  return false;
}

/** The recording as the service worker stores it, and the waits on it a check needs before it reads a step. */
export function recordingOf(worker: Worker): {
  session: () => Promise<Session | null>;
  stepCount: () => Promise<number>;
  stepsReach: (count: number) => Promise<Session | null>;
  settled: () => Promise<Session | null>;
} {
  const session = async (): Promise<Session | null> =>
    SessionSchema.nullable().parse(
      await worker.evaluate(
        async () => (await chrome.storage.local.get("session"))["session"] ?? null,
      ),
    );
  const stepCount = async (): Promise<number> => (await session())?.steps.length ?? 0;
  return {
    session,
    stepCount,
    /**
     * The recording once it holds `count` steps, 20 seconds at most: a screenshot is taken some time after its step,
     * and the page must not move on before.
     */
    stepsReach: async (count) => {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const now = await session();
        if ((now?.steps.length ?? 0) >= count) {
          return now;
        }
        await Bun.sleep(200);
      }
      return session();
    },
    /** The recording once no step has arrived for a while: each step waits for its screenshot. */
    settled: async () => {
      let count = -1;
      for (let quiet = 0; quiet < 3;) {
        await Bun.sleep(600);
        const now = await stepCount();
        quiet = now === count ? quiet + 1 : 0;
        count = now;
      }
      return session();
    },
  };
}

/** The id of the newest download, which tells the next one from those before it. */
async function newestDownload(
  worker: Worker,
): Promise<{ id: number; filename: string; state: string } | undefined> {
  const [newest] = await worker.evaluate(async () =>
    (await chrome.downloads.search({ orderBy: ["-startTime"], limit: 1 })).map(
      ({ id, filename, state }) => ({ id, filename, state }),
    ),
  );
  return newest;
}

/**
 * Exports the recording with the popup's button, the popup open, and gives the path of the zip once its download is
 * complete: a download started after the click, a minute at most.
 */
export async function exported(worker: Worker, popup: PopupDriver): Promise<string> {
  const before = (await newestDownload(worker))?.id;
  await popup.click("#export");
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const newest = await newestDownload(worker);
    if (newest !== undefined && newest.id !== before && newest.state === "complete") {
      return newest.filename;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export download did not complete.");
}

/** Stops the recording from the popup, opened for it, exports it, and reads the zip from disk. */
export async function stoppedExport(worker: Worker, popup: PopupDriver): Promise<ExportZip> {
  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  return readExport(await exported(worker, popup));
}

/**
 * Every download of the profile, oldest first, once there are `atLeast` and none is in progress, a minute at most: an
 * export of many steps takes that long to build.
 */
export async function downloadsEnded(
  worker: Worker,
  atLeast: number,
): Promise<{ filename: string; state: string; error: string | null }[]> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const items = await worker.evaluate(async () =>
      (await chrome.downloads.search({ orderBy: ["startTime"] })).map(
        ({ filename, state, error }) => ({ filename, state, error: error ?? null }),
      ),
    );
    if (items.length >= atLeast && items.every(({ state }) => state !== "in_progress")) {
      return items;
    }
    await Bun.sleep(200);
  }
  throw new Error("The downloads did not end.");
}

/** Runs `scripts/replay.ts` on an export zip against the pages served at `base`: its exit code and all it printed. */
export async function replayed(
  zipPath: string,
  base: string,
): Promise<{ exitCode: number; output: string }> {
  const child = Bun.spawn(
    ["bun", join(import.meta.dir, "../scripts/replay.ts"), zipPath, "--base-url", base],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, output: `${stdout}${stderr}` };
}

/**
 * Asks the recorder in the top frame of the tab at `origin` to copy the card of the element clicked next, as the
 * tester's shortcut does.
 */
export async function pointToCopy(worker: Worker, origin: string): Promise<void> {
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}/*` });
    if (tab?.id === undefined) {
      throw new Error("No test tab.");
    }
    await chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 });
  }, origin);
  await Bun.sleep(200);
}

/** The element card the clipboard of `app` holds once one is copied, 5 seconds at most; what it holds otherwise. */
export async function copiedCard(app: Page): Promise<string> {
  let card = "";
  for (let attempt = 0; attempt < 50 && !card.startsWith("## Element:"); attempt += 1) {
    await Bun.sleep(100);
    card = await app.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  }
  return card;
}
