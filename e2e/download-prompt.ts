// What reaches the disk when a browser profile asks where to save each file (`download.prompt_for_download`, the
// preference Chrome's `PromptForDownloadLocation` policy sets) and the extension downloads an export.
//
//   bun e2e/download-prompt.ts [--browser=playwright|chromium|brave|<path>] [--prompt=false] [--shape=folder|zip|card]
//                              [--headed] [--recording=FILE] [--timeout=SECONDS]
//
// A recording is first made in Playwright's Chromium on the demo application and its storage kept (`--recording`
// reuses or writes one). The measured browser then starts with no Playwright client, since one takes over the
// download behavior: its own throwaway profile and Downloads folder, the preference set, the built extension loaded,
// the recording put back in its storage. Shapes:
// - `folder`: the real export, the popup's button in a tab of popup.html, one download per file.
// - `zip`: one `chrome.downloads.download` of the same files as one zip, as a single-file export would make.
// - `card`: the real element card on a page whose policy refuses the clipboard, two downloads.
// A file dialog exists only in a shown browser: `--headed` under the agentws session (`eval "$(agentws env)"`), its
// dialogs answered by hand while the probe waits. Headless, the browser cancels each download it would ask about. The
// probe prints each download's progress, then what is on disk and a verdict.
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { chromium } from "playwright";
import { z } from "zod";

import { folderName, sessionMarkdown, shotFile } from "../src/report.ts";
import { SessionSchema } from "../src/session.ts";
import type { Session } from "../src/session.ts";
import { launch, popupDriver, startApp } from "./kit.ts";

const EXTENSION = resolve(import.meta.dir, "..", "dist");
const EXTENSION_ID = "dfbdjffmipjbpnkljiabijmhmclgmdjn";
const EXPORT_FOLDER = "stepcapture";
const STEPS = 20;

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
const prompt = option("prompt") !== "false";
const shape = z.enum(["folder", "zip", "card"]).parse(option("shape") ?? "folder");
const recordingFile = option("recording");
const timeoutMs = Number(option("timeout") ?? (headed ? "180" : "30")) * 1000;
const started = Date.now();

function say(line: string): void {
  console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s] ${line}`);
}

/** A recording made through the real popup on the demo application, as the extension stores it. */
async function record(): Promise<Record<string, z.infer<typeof z.json>>> {
  const { server, origin } = startApp();
  const launched = await launch({ headless: true });
  const { context, worker, port } = launched;
  try {
    const app = context.pages()[0] ?? (await context.newPage());
    await app.goto(`${origin}/form`);
    const popup = popupDriver(worker, port);
    await popup.open();
    await popup.start("Export complet");
    await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
    const count = async (): Promise<number> =>
      Recorded.parse(
        await worker.evaluate(async () => (await chrome.storage.local.get("session"))["session"]),
      )?.steps.length ?? 0;
    await app.getByLabel("Nom").fill("Dupont");
    await app.getByLabel("Canton").selectOption("Vaud");
    while ((await count()) < STEPS) {
      await app.getByLabel("Actif").click();
      await Bun.sleep(700);
    }
    await Bun.sleep(1500);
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

/** A zip that stores its files uncompressed: enough for a browser to download, and for any unzip to read. */
function storedZip(
  files: readonly { readonly name: string; readonly data: Uint8Array }[],
): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const { name, data } of files) {
    const encoded = new TextEncoder().encode(name);
    const crc = Bun.hash.crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, encoded.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, encoded.length, true);
    entry.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), encoded, data);
    central.push(new Uint8Array(entry.buffer), encoded);
    offset += 30 + encoded.length + data.length;
  }
  const size = central.reduce((total, part) => total + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return Buffer.concat([...parts, ...central, new Uint8Array(end.buffer)]);
}

/** The files the export writes for this recording, under the export folder. */
function exportFiles(
  session: Session,
  stored: Record<string, z.infer<typeof z.json>>,
): { name: string; data: Uint8Array }[] {
  const names = session.steps.map((step, index) =>
    step.shot === null
      ? null
      : shotFile(index, String(stored[step.shot]).startsWith("data:image/png") ? "png" : "jpeg"),
  );
  const steps = session.steps.map((step, index) => ({ ...step, shot: names[index] ?? null }));
  const images = session.steps.flatMap((step, index) => {
    const name = names[index];
    return step.shot === null || name === null || name === undefined
      ? []
      : [{ name, data: Buffer.from(String(stored[step.shot]).split(",")[1] ?? "", "base64") }];
  });
  return [
    { name: "steps.md", data: new TextEncoder().encode(sessionMarkdown(session, names)) },
    {
      name: "steps.json",
      data: new TextEncoder().encode(JSON.stringify({ ...session, steps }, null, 2)),
    },
    ...images,
  ];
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

async function target(
  port: number,
  accept: (url: string, type: string) => boolean,
): Promise<string> {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const listed = await fetch(`http://127.0.0.1:${String(port)}/json/list`)
      .then(async (response) => Targets.parse(await response.json()))
      .catch(() => []);
    const found = listed.find(({ url, type }) => accept(url, type))?.webSocketDebuggerUrl;
    if (found !== undefined) {
      return found;
    }
    await Bun.sleep(100);
  }
  throw new Error("A DevTools target never appeared.");
}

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

const stored = await recording();
const session = SessionSchema.parse(stored["session"]);
const exportFolder = `${EXPORT_FOLDER}/${folderName(session)}`;
say(`recording: ${String(session.steps.length)} steps, export folder ${exportFolder}`);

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
  `${browserName} (${executable}) pid ${String(browser.pid)}, profile ${profile}, prompt ${String(prompt)}, shape ${shape}, ${headed ? "shown" : "headless"}`,
);

try {
  const worker = await target(
    port,
    (url, type) =>
      type === "service_worker" && url.startsWith(`chrome-extension://${EXTENSION_ID}/`),
  );
  say(`browser: ${String(await evaluate(worker, "navigator.userAgent"))}`);
  await evaluate(worker, `chrome.storage.local.set(${JSON.stringify(stored)}).then(() => 1)`);
  await evaluate(
    worker,
    `chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") }).then(() => 1)`,
  );
  const popup = await target(port, (url) => url.endsWith("/popup.html"));
  await evaluate(
    popup,
    `new Promise((ready) => document.readyState === "complete" ? ready(1) : addEventListener("load", () => ready(1)))`,
  );
  let expected: string[];
  if (shape === "folder") {
    expected = exportFiles(session, stored).map(({ name }) => `${exportFolder}/${name}`);
    await Bun.sleep(500);
    await evaluate(popup, `document.querySelector("#export").click(), 1`);
    say("export pressed in the popup");
  } else if (shape === "zip") {
    const zip = storedZip(exportFiles(session, stored));
    expected = [`${exportFolder}.zip`];
    await evaluate(
      worker,
      `chrome.downloads.download(${JSON.stringify({
        url: `data:application/zip;base64,${Buffer.from(zip).toString("base64")}`,
        filename: `${exportFolder}.zip`,
        saveAs: false,
        conflictAction: "overwrite",
      })}).then(() => 1)`,
    );
    say(`one zip of ${String(zip.length)} B asked for`);
  } else {
    expected = ["element.md", "element.png"];
    const url = `http://127.0.0.1:${String(page.port)}/`;
    await evaluate(worker, `chrome.tabs.create({ url: ${JSON.stringify(url)} }).then(() => 1)`);
    const tab = await target(port, (found, type) => type === "page" && found === url);
    await evaluate(
      tab,
      `new Promise((ready) => document.readyState === "complete" ? ready(1) : addEventListener("load", () => ready(1)))`,
    );
    await evaluate(
      worker,
      `chrome.tabs.query({ url: ${JSON.stringify(url)} }).then(([tab]) => chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 })).then(() => 1)`,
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

  const seen = new Map<number, string>();
  let settledAt = Date.now();
  let items: Item[] = [];
  while (Date.now() - started < timeoutMs) {
    items = Items.parse(
      await evaluate(
        popup,
        `chrome.downloads.search({}).then((found) => found.map(({ id, filename, state, error, exists, bytesReceived }) => ({ id, filename, state, error, exists, bytesReceived })))`,
      ),
    );
    for (const item of items) {
      const line = `${item.state}${item.error === undefined ? "" : ` ${item.error}`} ${item.filename === "" ? "(no file name)" : relative(downloads, item.filename)}`;
      if (seen.get(item.id) !== line) {
        seen.set(item.id, line);
        settledAt = Date.now();
        say(`download ${String(item.id)}: ${line}`);
      }
    }
    const notice = String(
      await evaluate(
        popup,
        `document.querySelector("#notice").textContent + document.querySelector("#error").textContent`,
      ),
    );
    if (notice !== "" && !seen.has(-1)) {
      seen.set(-1, notice);
      say(`popup: ${notice}`);
    }
    const done =
      items.length >= expected.length && items.every(({ state }) => state !== "in_progress");
    if (done && Date.now() - settledAt > 3000) {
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
        headed,
        downloads: Object.entries(
          Object.groupBy(
            items,
            ({ state, error }) => `${state}${error === undefined ? "" : ` ${error}`}`,
          ),
        ).map(([state, group]) => `${String(group?.length ?? 0)} ${state}`),
        onDisk: files,
        expected: expected.length,
        missing: missing.length,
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
