// The export's one download, followed to its end, in Playwright's Chromium with the unpacked extension.
// - A profile that asks where to save each download (Chrome's `PromptForDownloadLocation`): headless, the browser
//   cancels what it would ask about, as a tester's Cancel does. The export is then one download, reported cancelled
//   in the popup, and the recording is kept; a popup opened again while a long recording's zip builds (held there by
//   the test) says it is being prepared, not that the last export was cancelled; an element card's two files are
//   reported not saved.
// - A recording of 100 steps, each with a full-size screenshot (1920 × 1080, part of it photo-like noise): one zip
//   that completes, holds every image steps.md cites, and passes `unzip -t`.
// Usage: bun e2e/export.e2e.ts, after bun run build.
import { rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import type { Page } from "playwright";

import { SessionSchema } from "../src/export/session.ts";
import { EMBEDDED_SHOTS_MAX } from "../src/html-report/render.ts";
import {
  exportMismatch,
  launch,
  openReport,
  popupDriver,
  readExport,
  startApp,
  unzipProblem,
} from "./kit.ts";
import type { Launched, PopupDriver } from "./kit.ts";

const LARGE_STEPS = 100;
const MEBIBYTE = 1024 * 1024;
/** How long the popup may say the export of those steps is being prepared: 26 s were measured alone (issue #53). */
const BUILD_SECONDS = 120;
const NOISE = { width: 640, height: 360 };
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

const realDownloads = (): Promise<number | null> =>
  stat(join(homedir(), "Downloads")).then(
    ({ mtimeMs }) => mtimeMs,
    () => null,
  );

/** Every download of the profile once none is in progress. */
async function downloadsEnded(browser: Launched, atLeast: number) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const items = await browser.worker.evaluate(async () =>
      (await chrome.downloads.search({})).map(({ filename, state, error }) => ({
        filename,
        state,
        error: error ?? null,
      })),
    );
    if (items.length >= atLeast && items.every(({ state }) => state !== "in_progress")) {
      return items;
    }
    await Bun.sleep(200);
  }
  throw new Error("The downloads did not end.");
}

/** A recording made through the popup on the demo application: its first page, then a select. */
async function record(browser: Launched, origin: string) {
  const app = browser.context.pages()[0] ?? (await browser.context.newPage());
  await app.goto(`${origin}/form`);
  const popup = popupDriver(browser.worker, browser.port);
  await popup.open();
  await popup.start("Export suivi");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await app.getByLabel("Canton").selectOption("Valais");
  await popup.waitText("#summary", (text) => text.includes("2 étapes"));
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  return { app, popup };
}

/**
 * Makes the stopped recording `LARGE_STEPS` steps long, each with the same full-size screenshot of the page with
 * photo-like noise over part of it, and gives that screenshot's size in bytes.
 */
async function enlarge(browser: Launched, app: Page): Promise<number> {
  await app.setViewportSize({ width: 1920, height: 1080 });
  await app.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width, height });
    canvas.style.cssText = "position:fixed;right:0;bottom:0";
    const context = canvas.getContext("2d");
    const pixels = context?.createImageData(width, height);
    if (context === null || context === undefined || pixels === undefined) {
      throw new Error("No canvas.");
    }
    for (let at = 0; at < pixels.data.length; at += 1) {
      pixels.data[at] = at % 4 === 3 ? 255 : Math.floor(Math.random() * 256);
    }
    context.putImageData(pixels, 0, 0);
    document.body.append(canvas);
  }, NOISE);
  // The browser takes at most two captures a second, and the recording just took its own.
  await Bun.sleep(1100);
  return browser.worker.evaluate(async (steps) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const shot = await chrome.tabs.captureVisibleTab(
      tab?.windowId ?? chrome.windows.WINDOW_ID_CURRENT,
      {
        format: "png",
      },
    );
    const { session } = await chrome.storage.local.get<{
      session: { steps: { shot: string | null }[] };
    }>("session");
    const [first] = session.steps;
    const kept: Record<string, unknown> = {};
    const many = Array.from({ length: steps }, (_, index) => {
      const key = `shot:large-${String(index)}`;
      kept[key] = shot;
      return { ...first, shot: key, shotError: null };
    });
    await chrome.storage.local.set({ ...kept, session: { ...session, steps: many } });
    return Math.round((shot.length * 3) / 4);
  }, LARGE_STEPS);
}

/**
 * Holds the export of the recording `enlarge` made at its second screenshot, once it has stored that it read the first,
 * until `release` is called: a popup opened meanwhile meets the zip being built, however fast the machine builds it.
 * The export reads each screenshot from storage, and the hold is a wrapper of that read in the service worker.
 * `reached` waits until the export is held there, its count stored for the popup.
 */
async function holdExport(
  browser: Launched,
): Promise<{ reached: () => Promise<void>; release: () => Promise<void> }> {
  await browser.worker.evaluate(() => {
    const local = chrome.storage.local;
    const { get } = local;
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    Object.assign(globalThis, {
      releaseExport: () => {
        release();
        Object.assign(local, { get });
      },
    });
    // Every other read, the worker's own, goes through as it came.
    const read = (keys: unknown, ...rest: unknown[]): unknown =>
      Reflect.apply(get, local, [keys, ...rest]);
    Object.assign(local, {
      get: (keys: unknown, ...rest: unknown[]) =>
        keys === "shot:large-1" ? held.then(() => read(keys, ...rest)) : read(keys, ...rest),
    });
  });
  return {
    reached: () =>
      browser.worker.evaluate(async (of) => {
        for (let attempt = 0; attempt < 600; attempt += 1) {
          const { export: state } = await chrome.storage.local.get<{ export?: unknown }>("export");
          if (JSON.stringify(state) === JSON.stringify({ images: 1, of })) {
            return;
          }
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        }
        throw new Error("The export was never held at its second screenshot.");
      }, LARGE_STEPS),
    release: () =>
      browser.worker.evaluate(() => {
        (globalThis as unknown as { releaseExport: () => void }).releaseExport();
      }),
  };
}

/** Lets the popup close and opens it again, as a tester who clicked elsewhere then on the icon. */
async function reopen(popup: PopupDriver, app: Page): Promise<void> {
  await popup.run("setTimeout(() => close(), 0), 1");
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (
      await popup.run("1").then(
        () => false,
        () => true,
      )
    ) {
      await app.bringToFront();
      await popup.open();
      return;
    }
    await Bun.sleep(100);
  }
  throw new Error("The popup did not close.");
}

const realBefore = await realDownloads();
const { server, origin } = startApp();
const cards = Bun.serve({
  port: 0,
  fetch: () =>
    new Response(
      `<!doctype html><title>Carte</title><button id="target" style="margin:80px;padding:20px">Archiver</button>`,
      { headers: { "content-type": "text/html", "permissions-policy": "clipboard-write=()" } },
    ),
});

const asking = await launch({ headless: true, promptForDownload: true });
try {
  const { app, popup } = await record(asking, origin);
  await popup.click("#export");
  const said = await popup.waitText("#exported", (text) => !text.startsWith("Préparation"));
  const ended = await downloadsEnded(asking, 1);
  const asked = await asking.worker.evaluate(
    async () => (await chrome.storage.local.get("export"))["export"],
  );
  check(
    "asked where to save, the export is one download, of a zip",
    ended.length === 1 && JSON.stringify(asked).includes('.zip"'),
    `${JSON.stringify(ended)} ${JSON.stringify(asked)}`,
  );
  check(
    "a cancelled save is reported cancelled in the popup, with the export offered again",
    ended[0]?.state === "interrupted" &&
      ended[0].error === "USER_CANCELED" &&
      said.startsWith("Export annulé : le fichier n'a pas été enregistré.") &&
      (await popup.visible("#export")),
    `${said}\n${JSON.stringify(ended)}`,
  );
  const kept = SessionSchema.nullable().parse(
    await asking.worker.evaluate(
      async () => (await chrome.storage.local.get("session"))["session"],
    ),
  );
  check("the recording is kept when its export is cancelled", kept?.steps.length === 2);
  await app.bringToFront();
  await popup.open();
  check(
    "the popup opened again still says the export was cancelled",
    (await popup.waitText("#exported", (text) => text !== "")).startsWith("Export annulé"),
    await popup.text("#exported"),
  );

  await enlarge(asking, app);
  await app.bringToFront();
  await popup.open();
  await popup.waitText("#summary", (text) => text.includes(`${String(LARGE_STEPS)} étapes`));
  const hold = await holdExport(asking);
  await popup.click("#export");
  // Opened again before the worker says the build started, the popup would rightly show the last outcome.
  await hold.reached();
  await reopen(popup, app);
  const building = await popup.waitText("#exported", (text) => text !== "");
  check(
    "a popup opened again while the zip builds says it is being prepared, not the last outcome",
    building.startsWith("Préparation de l'export"),
    building,
  );
  const counted = await popup.waitText("#exported", (text) => /image \d+ sur \d+…$/u.test(text));
  check(
    "it then counts the screenshots ready as the zip builds",
    counted === `Préparation de l'export : image 1 sur ${String(LARGE_STEPS)}…`,
    counted,
  );
  await hold.release();
  // The zip of a hundred full-size screenshots takes some seconds to build, more on a loaded machine (issue #53).
  const again = await popup.waitText(
    "#exported",
    (text) => text.startsWith("Export annulé"),
    BUILD_SECONDS,
  );
  const twice = await downloadsEnded(asking, 2);
  check(
    "once built, that export too is one download, cancelled and said so",
    twice.length === 2 && twice.every(({ error }) => error === "USER_CANCELED"),
    `${again}\n${JSON.stringify(twice)}`,
  );

  await app.goto(`http://127.0.0.1:${String(cards.port)}/`);
  await asking.worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "http://127.0.0.1/*" });
    if (tab?.id === undefined) {
      throw new Error("No card tab.");
    }
    await chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 });
  });
  await Bun.sleep(200);
  const box = await app.locator("#target").boundingBox();
  await app.mouse.click((box?.x ?? 0) + 10, (box?.y ?? 0) + 10);
  const notice = (): Promise<string> =>
    app.evaluate(() => document.querySelector("[data-stepcapture-notice]")?.textContent ?? "");
  let cardSaid = "";
  for (let attempt = 0; attempt < 50 && !cardSaid.includes("pas enregistrée"); attempt += 1) {
    await Bun.sleep(100);
    cardSaid = await notice();
  }
  check(
    "the card's files, both cancelled, are said not saved, each by its name",
    cardSaid ===
      "Copie impossible sur cette page, et la fiche n'est pas enregistrée : element.md annulé, element.png annulé.",
    cardSaid,
  );
} finally {
  await asking.context.close();
  await rm(asking.profile, { recursive: true, force: true });
}

const large = await launch({ headless: true });
try {
  const { app, popup } = await record(large, origin);
  const shotBytes = await enlarge(large, app);
  await app.bringToFront();
  await popup.open();
  await popup.waitText("#summary", (text) => text.includes(`${String(LARGE_STEPS)} étapes`));
  const started = Date.now();
  await popup.click("#export");
  const said = await popup.waitText(
    "#exported",
    (text) => text.startsWith("Exporté"),
    BUILD_SECONDS,
  );
  const [written] = await downloadsEnded(large, 1);
  const seconds = (Date.now() - started) / 1000;
  const zip = await readExport(written?.filename ?? "");
  const size = (await stat(zip.path)).size;
  console.log(
    `     ${String(LARGE_STEPS)} screenshots of ${String(Math.round(shotBytes / 1024))} KiB: a zip of ${String(Math.round(size / 1024 / 1024))} MiB in ${seconds.toFixed(1)} s`,
  );
  check(
    `a recording of ${String(LARGE_STEPS)} full-size screenshots exports as one zip that completes`,
    written?.state === "complete" &&
      said === `Exporté : ${zip.path}` &&
      size > LARGE_STEPS * shotBytes,
    `${said} ${JSON.stringify(written)}`,
  );
  check(
    "that zip holds every image steps.md cites, and passes unzip's integrity test",
    zip.entries.size === LARGE_STEPS + 3 &&
      exportMismatch(zip) === "" &&
      unzipProblem(zip.path) === "",
    `${exportMismatch(zip)} ${unzipProblem(zip.path)}`,
  );
  const htmlBytes = zip.entries.get("steps.html")?.length ?? 0;
  const linked = await openReport(large.context, zip, true);
  check(
    `screenshots past ${String(EMBEDDED_SHOTS_MAX / 1024 / 1024)} MiB stay out of steps.html, which shows the files beside it and says so`,
    LARGE_STEPS * shotBytes > EMBEDDED_SHOTS_MAX &&
      htmlBytes < MEBIBYTE &&
      linked.images === LARGE_STEPS &&
      linked.loaded === LARGE_STEPS &&
      linked.elsewhere.length === 0 &&
      linked.console.length === 0 &&
      linked.text.includes("Les captures ne sont pas incluses dans ce fichier"),
    `steps.html ${String(htmlBytes)} bytes, ${JSON.stringify({ ...linked, text: "" })}`,
  );
} finally {
  await large.context.close();
  await rm(large.profile, { recursive: true, force: true });
  await server.stop(true);
  await cards.stop(true);
}

check("the user's real Downloads folder is untouched", (await realDownloads()) === realBefore);

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
