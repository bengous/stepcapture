// The export into a folder chosen on disk, in Playwright's Chromium with the unpacked extension. The browser's folder
// picker is a native dialog no headless browser shows: the folder is put where the settings page keeps the one it
// picks (the extension's IndexedDB) as a handle on a folder of the extension's private file system, which the
// browser always gives access to. Checked:
// - the settings page names the chosen folder; the export is written there as one zip, which holds what an export
//   under Downloads holds, and nothing is downloaded; neither the zip nor what the popup's step list shows names
//   the folder;
// - the folder deleted, the export goes under Downloads and the popup says which folder could not be written and why;
// - "Ne plus l'utiliser" on the settings page: the export goes under Downloads, said as before.
// Usage: bun e2e/disk-folder.e2e.ts, after bun run build.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Page } from "playwright";

import { exportMismatch, launch, popupDriver, readExport, startApp, unzipProblem } from "./kit.ts";
import type { Launched, PopupDriver } from "./kit.ts";

/** A folder name no export holds otherwise: finding it in one would mean the chosen folder leaked into it. */
const FOLDER = "dossier-prive-7f3a";
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

async function downloads(browser: Launched) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const items = await browser.worker.evaluate(async () =>
      (await chrome.downloads.search({})).map(({ filename, state }) => ({ filename, state })),
    );
    if (items.every(({ state }) => state !== "in_progress")) {
      return items;
    }
    await Bun.sleep(100);
  }
  throw new Error("The downloads did not end.");
}

/** Puts a folder of the extension's private file system where the settings page keeps the chosen one. */
function choosePrivateFolder(settings: Page, name: string): Promise<void> {
  return settings.evaluate(async (folderName) => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle(folderName, { create: true });
    const opening = indexedDB.open("stepcapture", 1);
    opening.addEventListener("upgradeneeded", () => opening.result.createObjectStore("folders"));
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      opening.addEventListener("success", () => resolve(opening.result));
      opening.addEventListener("error", () => reject(opening.error ?? new Error("IndexedDB")));
    });
    await new Promise((resolve, reject) => {
      const transaction = database.transaction("folders", "readwrite");
      transaction.objectStore("folders").put(folder, "export");
      transaction.addEventListener("complete", resolve);
      transaction.addEventListener("error", () => reject(transaction.error));
    });
  }, name);
}

/** The files of the private folder, each as base64. */
function privateFiles(settings: Page, name: string): Promise<Record<string, string>> {
  return settings.evaluate(async (folderName) => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle(folderName);
    const files: Record<string, string> = {};
    for await (const [file, handle] of folder.entries()) {
      if (handle instanceof FileSystemFileHandle) {
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
        let binary = "";
        for (const byte of bytes) {
          binary += String.fromCodePoint(byte);
        }
        files[file] = btoa(binary);
      }
    }
    return files;
  }, name);
}

/** The text of `selector` once the page has filled it (it asks for the folder after it loads), 5 s at most. */
async function filled(page: Page, selector: string, previous = ""): Promise<string> {
  let text = "";
  for (let attempt = 0; attempt < 50; attempt += 1) {
    text = (await page.locator(selector).textContent()) ?? "";
    if (text !== "" && text !== previous) {
      return text;
    }
    await Bun.sleep(100);
  }
  return text;
}

async function exportFromPopup(browser: Launched, popup: PopupDriver, app: Page): Promise<string> {
  // The popup shows the last export's outcome as it opens: forgotten, so that only this export's is read.
  await browser.worker.evaluate(() => chrome.storage.local.remove("export"));
  await app.bringToFront();
  await popup.open();
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  await popup.click("#export");
  // Its outcome: neither the preparation nor the download still under way (`Export en cours`, `src/pages/export-line.ts`).
  return popup.waitText(
    "#exported",
    (text) => text !== "" && !text.startsWith("Préparation") && !text.includes("Export en cours"),
    30,
  );
}

const { server, origin } = startApp();
const browser = await launch({ headless: true });
const scratch = await mkdtemp(join(tmpdir(), "stepcapture-disk-folder-"));
try {
  const app = browser.context.pages()[0] ?? (await browser.context.newPage());
  await app.goto(`${origin}/form`);
  const popup = popupDriver(browser.worker, browser.port);
  await popup.open();
  await popup.start("Dossier choisi");
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  await app.getByLabel("Canton").selectOption("Valais");
  await popup.waitText("#summary", (text) => text.includes("2 étapes"));
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));

  const settings = await browser.context.newPage();
  const settingsUrl = new URL("options.html", browser.worker.url()).href;
  await settings.goto(settingsUrl);
  const none = await filled(settings, "#disk-folder");
  check(
    "with no folder chosen, the settings page says the export goes under Downloads",
    none === "Aucun : l'export va sous Téléchargements." &&
      !(await settings.locator("#forget-folder").isVisible()),
    none,
  );
  await choosePrivateFolder(settings, FOLDER);
  await settings.reload();
  const named = await filled(settings, "#disk-folder");
  check(
    "the settings page names the chosen folder",
    named === `« ${FOLDER} » : l'export y est écrit.` &&
      (await settings.locator("#forget-folder").isVisible()),
    named,
  );

  const said = await exportFromPopup(browser, popup, app);
  const files = await privateFiles(settings, FOLDER);
  const [zipName = ""] = Object.keys(files);
  check(
    "the export is written in the chosen folder as one zip, and the popup names the folder and the file",
    Object.keys(files).length === 1 &&
      zipName.endsWith("_dossier-choisi.zip") &&
      said === `Exporté dans le dossier « ${FOLDER} » : ${zipName}`,
    `${said} ${JSON.stringify(Object.keys(files))}`,
  );
  check("nothing is downloaded", (await downloads(browser)).length === 0);
  const zipPath = join(scratch, zipName);
  await writeFile(zipPath, Buffer.from(files[zipName] ?? "", "base64"));
  const zip = await readExport(zipPath);
  check(
    "that zip holds steps.html, steps.md, steps.json and the images they cite, and passes unzip's test",
    [...zip.entries.keys()].filter((name) => !name.includes("-framed.")).length === 5 &&
      exportMismatch(zip) === "" &&
      unzipProblem(zipPath) === "",
    `${exportMismatch(zip)} ${unzipProblem(zipPath)}`,
  );
  check(
    "the export does not name the chosen folder",
    !zip.markdown.includes(FOLDER) && !zip.json.includes(FOLDER) && !zip.html.includes(FOLDER),
  );
  check(
    "the popup's step list does not name the chosen folder",
    !(await popup.text("#steps")).includes(FOLDER),
  );

  await settings.evaluate(async (folderName) => {
    await (await navigator.storage.getDirectory()).removeEntry(folderName, { recursive: true });
  }, FOLDER);
  const fallback = await exportFromPopup(browser, popup, app);
  const landed = await downloads(browser);
  check(
    "the chosen folder deleted, the export goes under Downloads, and the popup says which folder failed and why",
    landed.length === 1 &&
      landed[0]?.state === "complete" &&
      fallback ===
        `Le dossier « ${FOLDER} » choisi dans les réglages n'a pas pu être écrit (il n'existe plus) : l'export va sous Téléchargements. Exporté : ${landed[0].filename}` &&
      (await popup.run("document.querySelector('#exported').className")) === "error",
    `${fallback} ${JSON.stringify(landed)}`,
  );
  const fallbackZip = await readExport(landed[0]?.filename ?? "");
  check(
    "that zip is a whole export too, and does not name the folder",
    exportMismatch(fallbackZip) === "" &&
      !fallbackZip.markdown.includes(FOLDER) &&
      !fallbackZip.json.includes(FOLDER) &&
      !fallbackZip.html.includes(FOLDER),
    exportMismatch(fallbackZip),
  );

  await settings.reload();
  const before = await filled(settings, "#disk-folder");
  await settings.locator("#forget-folder").click();
  const forgotten = await filled(settings, "#disk-folder", before);
  const plain = await exportFromPopup(browser, popup, app);
  const both = await downloads(browser);
  check(
    "once the folder is no longer used, the export goes under Downloads and is said as before",
    forgotten === "Aucun : l'export va sous Téléchargements." &&
      both.at(-1)?.state === "complete" &&
      plain === `Exporté : ${both.at(-1)?.filename ?? "?"}`,
    `${forgotten} | ${plain} ${JSON.stringify(both)}`,
  );
} finally {
  await browser.context.close();
  await rm(browser.profile, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
  await server.stop(true);
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
