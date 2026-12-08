// What reaches the disk, and what the tester is told, when a browser profile asks where to save each file
// (`download.prompt_for_download`, the preference Chrome's `PromptForDownloadLocation` policy sets) and the extension
// downloads an export or an element card.
//
//   bun e2e/download-prompt.ts [--browser=playwright|chromium|brave|<path>] [--prompt=false] [--shape=export|card]
//                              [--popup=tab|toolbar] [--steps=N] [--heavy] [--headed] [--recording=FILE]
//                              [--timeout=SECONDS]
//
// A recording of `--steps` steps (20 by default) is first made in Playwright's Chromium on the demo application and
// its storage kept (`--recording` reuses or writes one); `--heavy` records at 1920 × 1080 with a photo-like area, for
// full-size screenshots of a megabyte or more. The measured browser then starts with no Playwright client, since one
// takes over the download behavior: its own throwaway profile and Downloads folder, the preference set, the built
// extension loaded, the recording put back in its storage. Shapes:
// - `export`: the real export, one zip, from the popup's button: in a tab of popup.html (`--popup=tab`), or in the
//   toolbar popup (`--popup=toolbar`), which the probe opens again once the download has ended if it closed meanwhile.
// - `card`: the real element card on a page whose policy refuses the clipboard, two downloads.
// A file dialog exists only in a shown browser: `--headed` under the agentws session (`eval "$(agentws env)"`), its
// dialogs answered by hand while the probe waits. Headless, the browser cancels each download it would ask about. The
// probe prints each download's progress, whether the service worker runs, what the popup or the page says, then what
// is on disk, the zip checked against its steps.md, and a verdict.
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { chromium } from "playwright";
import { z } from "zod";

import { folderName } from "../src/export/report.ts";
import { SessionSchema } from "../src/export/session.ts";
import { exportMismatch, launch, popupDriver, readExport, startApp } from "./kit.ts";

const EXTENSION = resolve(import.meta.dir, "..", "dist");
const EXTENSION_ID = "dfbdjffmipjbpnkljiabijmhmclgmdjn";
const EXPORT_FOLDER = "stepcapture";
const HEAVY_VIEWPORT = { width: 1920, height: 1080 };
const NOISE = { width: 960, height: 540 };

const Targets = z.array(
  z.object({ type: z.string(), url: z.string(), webSocketDebuggerUrl: z.string().optional() }),
);
const Reply = z.object({
  id: z.number().optional(),
  result: z
    .object({
      result: z.object({ value: z.json().optional() }).optional(),
      exceptionDetails: z
        .object({ text: z.string(), exception: z.object({ description: z.string() }).optional() })
        .optional(),
    })
    .optional(),
  error: z.object({ message: z.string() }).optional(),
});
const Stored = z.record(z.string(), z.json());
const Items = z.array(
  z.object({
    id: z.number(),
    filename: z.string(),
    state: z.string(),
    error: z.string().optional(),
    exists: z.boolean(),
    bytesReceived: z.number(),
  }),
);
type Item = z.infer<typeof Items>[number];
const Recorded = z.object({ steps: z.array(z.unknown()) }).optional();
const Rect = z.object({ x: z.number(), y: z.number() });

const option = (name: string): string | undefined =>
  process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
const BROWSERS: Readonly<Record<string, string>> = {
  playwright: chromium.executablePath(),
  chromium: "/usr/bin/chromium",
  brave: "/usr/bin/brave",
};
const browserName = option("browser") ?? "playwright";
const executable = BROWSERS[browserName] ?? browserName;
const headed = process.argv.includes("--headed");
const heavy = process.argv.includes("--heavy");
const prompt = option("prompt") !== "false";
const shape = z.enum(["export", "card"]).parse(option("shape") ?? "export");
const popupKind = z.enum(["tab", "toolbar"]).parse(option("popup") ?? "tab");
const stepCount = Number(option("steps") ?? "20");
const recordingFile = option("recording");
const timeoutMs = Number(option("timeout") ?? (headed ? "180" : "30")) * 1000;
const started = Date.now();

function say(line: string): void {
  console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s] ${line}`);
}

/** A recording made through the real popup on the demo application, as the extension stores it. */
async function record(): Promise<Record<string, z.infer<typeof z.json>>> {
  const { server, origin } = startApp();
  const launched = await launch(
    heavy ? { headless: true, viewport: HEAVY_VIEWPORT } : { headless: true },
  );
  const { context, worker, port } = launched;
  try {
    const app = context.pages()[0] ?? (await context.newPage());
    await app.goto(`${origin}/form`);
    if (heavy) {
      await app.evaluate(({ width, height }) => {
        const canvas = document.createElement("canvas");
        Object.assign(canvas, { width, height });
        canvas.style.cssText = "position:fixed;right:0;bottom:0;pointer-events:none";
        const pixels = new ImageData(width, height);
        for (let at = 0; at < pixels.data.length; at += 1) {
          pixels.data[at] = at % 4 === 3 ? 255 : Math.floor(Math.random() * 256);
        }
        canvas.getContext("2d")?.putImageData(pixels, 0, 0);
        document.body.append(canvas);
      }, NOISE);
    }
    const popup = popupDriver(worker, port);
    await popup.open();
    await popup.start("Export complet");
    await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
    const count = async (): Promise<number> =>
      Recorded.parse(
        await worker.evaluate(async () => (await chrome.storage.local.get("session"))["session"]),
      )?.steps.length ?? 0;
    await app.getByLabel("Nom").fill("Dupont");
    await app.getByLabel("Canton").selectOption("Valais");
    while ((await count()) < stepCount) {
      await app.getByLabel("Actif").click();
      await Bun.sleep(700);
    }
    await Bun.sleep(1500);
    await app.bringToFront();
    await popup.open();
    await popup.click("#stop");
    await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
    const stored = Stored.parse(await worker.evaluate(() => chrome.storage.local.get(null)));
    const session = SessionSchema.parse(stored["session"]);
    if (session.steps.some((step) => step.shot === null)) {
      throw new Error("A step of the recording has no screenshot.");
    }
    return stored;
  } finally {
    await context.close();
    await server.stop(true);
    await rm(launched.profile, { recursive: true, force: true });
  }
}

async function recording(): Promise<Record<string, z.infer<typeof z.json>>> {
  if (recordingFile !== undefined && (await Bun.file(recordingFile).exists())) {
    return Stored.parse(await Bun.file(recordingFile).json());
  }
  const stored = await record();
  if (recordingFile !== undefined) {
    await Bun.write(recordingFile, JSON.stringify(stored));
  }
  return stored;
}

function evaluate(socketUrl: string, expression: string): Promise<unknown> {
  return command(socketUrl, "Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
}

function command(
  socketUrl: string,
  method: string,
  params: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  return new Promise((done, fail) => {
    const socket = new WebSocket(socketUrl);
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ id: 1, method, params }));
    });
    socket.addEventListener("error", () => {
      fail(new Error(`The DevTools socket for ${method} failed.`));
    });
    socket.addEventListener("message", (event) => {
      const reply = Reply.parse(JSON.parse(String(event.data)));
      if (reply.id !== 1) {
        return;
      }
      socket.close();
      const details = reply.result?.exceptionDetails;
      const thrown =
        details === undefined ? undefined : (details.exception?.description ?? details.text);
      if (thrown !== undefined) {
        fail(new Error(thrown));
      } else if (reply.error === undefined) {
        done(reply.result?.result?.value);
      } else {
        fail(new Error(reply.error.message));
      }
    });
  });
}

function listed(port: number): Promise<z.infer<typeof Targets>> {
  return fetch(`http://127.0.0.1:${String(port)}/json/list`)
    .then(async (response) => Targets.parse(await response.json()))
    .catch(() => []);
}

async function target(
  port: number,
  accept: (url: string, type: string) => boolean,
): Promise<string> {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const found = (await listed(port)).find(({ url, type }) =>
      accept(url, type),
    )?.webSocketDebuggerUrl;
    if (found !== undefined) {
      return found;
    }
    await Bun.sleep(100);
  }
  throw new Error("A DevTools target never appeared.");
}

const isWorker = (url: string, type: string): boolean =>
  type === "service_worker" && url.startsWith(`chrome-extension://${EXTENSION_ID}/`);
const isPopup = (url: string): boolean => url.endsWith("/popup.html");

async function onDisk(folder: string): Promise<string[]> {
  const names = await readdir(folder, { recursive: true }).catch((): string[] => []);
  const sized = await Promise.all(
    names.map(async (name) => {
      const info = await stat(join(folder, name));
      return info.isDirectory() ? null : `${name} (${String(info.size)} B)`;
    }),
  );
  return sized.flatMap((line) => (line === null ? [] : [line])).toSorted();
}

const pageReady = `new Promise((ready) => document.readyState === "complete" ? ready(1) : addEventListener("load", () => ready(1)))`;
const popupSays = `[...document.querySelectorAll("#exported, #notice, #error")].map((line) => line.textContent).filter(Boolean).join(" | ")`;
const pageSays = `document.querySelector("[data-stepcapture-notice]")?.textContent ?? ""`;

const stored = await recording();
const session = SessionSchema.parse(stored["session"]);
const exportName = `${EXPORT_FOLDER}/${folderName(session)}.zip`;
const shotBytes = session.steps.reduce(
  (total, step) =>
    total + (step.shot === null ? 0 : Math.round((String(stored[step.shot]).length * 3) / 4)),
  0,
);
say(
  `recording: ${String(session.steps.length)} steps, ${String(Math.round(shotBytes / 1024 / 1024))} MiB of screenshots, export ${exportName}`,
);

const profile = await mkdtemp(join(tmpdir(), "stepcapture-prompt-"));
const downloads = join(profile, "Downloads");
await mkdir(join(profile, "Default"), { recursive: true });
await mkdir(downloads, { recursive: true });
await writeFile(
  join(profile, "Default", "Preferences"),
  JSON.stringify({ download: { default_directory: downloads, prompt_for_download: prompt } }),
);
// Chromium stages each download in the XDG download folder: without one of its own, the user's Downloads.
const config = join(profile, "xdg-config");
await mkdir(config, { recursive: true });
await writeFile(join(config, "user-dirs.dirs"), `XDG_DOWNLOAD_DIR="${downloads}"\n`);
const realDownloads = join(homedir(), "Downloads");
const realBefore = await stat(realDownloads).then(
  ({ mtimeMs }) => mtimeMs,
  () => null,
);

const free = Bun.serve({ port: 0, fetch: () => new Response("") });
const port = free.port ?? 0;
await free.stop(true);
// The card's page refuses the clipboard, so the card goes to files.
const page = Bun.serve({
  port: 0,
  fetch: () =>
    new Response(
      `<!doctype html><title>Carte</title><button id="target" style="margin:80px;padding:20px">Enregistrer</button>`,
      { headers: { "content-type": "text/html", "permissions-policy": "clipboard-write=()" } },
    ),
});
const browser = Bun.spawn(
  [
    executable,
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${String(port)}`,
    `--disable-extensions-except=${EXTENSION}`,
    `--load-extension=${EXTENSION}`,
    "--no-first-run",
    "--no-default-browser-check",
    ...(headed ? ["--ozone-platform=wayland"] : ["--headless=new"]),
    "about:blank",
  ],
  {
    env: {
      ...process.env,
      XDG_CONFIG_HOME: config,
      // Without a session bus, Chromium draws its own GTK file dialog on the shown session's display. With the
      // user's bus, it asks the desktop portal, which shows the dialog on the user's own screen.
      DBUS_SESSION_BUS_ADDRESS: "unix:path=/nonexistent",
    },
    stdout: "ignore",
    stderr: "ignore",
  },
);
say(
  `${browserName} (${executable}) pid ${String(browser.pid)}, profile ${profile}, prompt ${String(prompt)}, shape ${shape}, popup ${popupKind}, ${headed ? "shown" : "headless"}`,
);

try {
  const worker = await target(port, isWorker);
  say(`browser: ${String(await evaluate(worker, "navigator.userAgent"))}`);
  // One key per command: a DevTools message holding a whole large recording never arrives.
  for (const [key, value] of Object.entries(stored)) {
    await evaluate(
      worker,
      `chrome.storage.local.set(${JSON.stringify({ [key]: value })}).then(() => 1)`,
    );
  }
  const openPopup = async (): Promise<string> => {
    const running = await target(port, isWorker);
    await evaluate(
      running,
      popupKind === "toolbar"
        ? `chrome.action.openPopup().then(() => 1)`
        : `chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") }).then(() => 1)`,
    );
    const opened = await target(port, isPopup);
    // A new tab is listed under its URL while it still holds its first, blank document, without `chrome`.
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await evaluate(opened, pageReady);
      if ((await evaluate(opened, `typeof chrome.downloads`).catch(() => "")) === "object") {
        return opened;
      }
      await Bun.sleep(100);
    }
    throw new Error("The popup never loaded.");
  };
  let popup = await openPopup();
  let tab: string | null = null;
  let expected: string[];
  if (shape === "export") {
    expected = [exportName];
    await Bun.sleep(500);
    await evaluate(popup, `document.querySelector("#export").click(), 1`);
    say("export pressed in the popup");
  } else {
    expected = ["element.md", "element.png"];
    const url = `http://127.0.0.1:${String(page.port)}/`;
    await evaluate(popup, `chrome.tabs.create({ url: ${JSON.stringify(url)} }).then(() => 1)`);
    tab = await target(port, (found, type) => type === "page" && found === url);
    await evaluate(tab, pageReady);
    await evaluate(
      popup,
      `chrome.tabs.query({ url: ${JSON.stringify(url)} }).then(([found]) => chrome.tabs.sendMessage(found.id, { type: "copy" }, { frameId: 0 })).then(() => 1)`,
    );
    await Bun.sleep(300);
    const { x, y } = Rect.parse(
      await evaluate(
        tab,
        `(() => { const box = document.querySelector("#target").getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`,
      ),
    );
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await command(tab, "Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    say("element card pointed at and clicked on a page that refuses the clipboard");
  }

  const seen = new Map<string, string>();
  const note = (key: string, line: string): void => {
    if (seen.get(key) !== line) {
      seen.set(key, line);
      say(`${key}: ${line}`);
    }
  };
  let settledAt = Date.now();
  let items: Item[] = [];
  let told = "";
  let popupClosed = false;
  while (Date.now() - started < timeoutMs) {
    const targets = await listed(port);
    note(
      "service worker",
      targets.some(({ url, type }) => isWorker(url, type)) ? "running" : "stopped",
    );
    const popupOpen = targets.some(({ url }) => isPopup(url));
    note("popup", popupOpen ? "open" : "closed");
    popupClosed ||= !popupOpen;
    // Listing downloads from a page leaves the service worker to its own lifetime.
    const lister = popupOpen ? popup : tab;
    const before = items;
    if (lister !== null) {
      items = Items.parse(
        await evaluate(
          lister,
          `chrome.downloads.search({}).then((found) => found.map(({ id, filename, state, error, exists, bytesReceived }) => ({ id, filename, state, error, exists, bytesReceived })))`,
        ).catch(() => before),
      );
    }
    for (const item of items) {
      const line = `${item.state}${item.error === undefined ? "" : ` ${item.error}`} ${item.filename === "" ? "(no file name)" : relative(downloads, item.filename)}`;
      if (seen.get(`download ${String(item.id)}`) !== line) {
        settledAt = Date.now();
      }
      note(`download ${String(item.id)}`, line);
    }
    const ended =
      items.length >= expected.length && items.every(({ state }) => state !== "in_progress");
    if (shape === "export" && popupKind === "toolbar" && !popupOpen) {
      await Bun.sleep(2000);
      say("the toolbar popup closed: opening it again, as a tester would");
      popup = await openPopup();
      continue;
    }
    const toldBefore = told;
    const says =
      shape === "export"
        ? popupOpen
          ? String(await evaluate(popup, popupSays).catch(() => toldBefore))
          : told
        : String(await evaluate(tab ?? popup, pageSays).catch(() => toldBefore));
    if (says !== "") {
      told = says;
      note(shape === "export" ? "popup says" : "page says", says);
    }
    const final =
      shape === "export"
        ? !told.startsWith("Préparation") && !told.startsWith("Export en cours")
        : told.includes("Fiche") || told.includes("fiche n'est pas");
    if (ended && final && Date.now() - settledAt > 3000) {
      break;
    }
    await Bun.sleep(250);
  }
  const files = await onDisk(downloads);
  const written = new Set(files.map((line) => line.replace(/ \(\d+ B\)$/u, "")));
  const missing =
    shape === "card"
      ? expected.filter((name) => ![...written].some((path) => path.endsWith(`/${name}`)))
      : expected.filter((name) => !written.has(name));
  const zipItem = items.find(({ filename }) => filename.endsWith(".zip"));
  const zip =
    shape === "export" && zipItem?.state === "complete" ? await readExport(zipItem.filename) : null;
  const realAfter = await stat(realDownloads).then(
    ({ mtimeMs }) => mtimeMs,
    () => null,
  );
  console.log(
    JSON.stringify(
      {
        browser: browserName,
        prompt,
        shape,
        popup: popupKind,
        headed,
        steps: session.steps.length,
        downloads: Object.entries(
          Object.groupBy(
            items,
            ({ state, error }) => `${state}${error === undefined ? "" : ` ${error}`}`,
          ),
        ).map(([state, group]) => `${String(group?.length ?? 0)} ${state}`),
        onDisk: files,
        zip:
          zip === null
            ? null
            : {
                path: zip.path,
                bytes: (await stat(zip.path)).size,
                entries: zip.entries.size,
                matchesStepsMd: exportMismatch(zip) === "" || exportMismatch(zip),
              },
        told,
        popupClosedDuringRun: popupClosed,
        verdict: missing.length === 0 ? "complete" : files.length === 0 ? "nothing" : "incomplete",
        realDownloadsUntouched: realBefore === realAfter,
      },
      null,
      2,
    ),
  );
} finally {
  browser.kill();
  await browser.exited;
  await page.stop(true);
  await rm(profile, { recursive: true, force: true });
}
