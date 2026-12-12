// The settings page and what each setting changes, through the real options page and the real popup: a refused
// folder says why, the export lands in the chosen folder, JPEG gives JPEG files that steps.md and steps.json name,
// the mask default ticks the popup's checkbox, the shortcuts shown are the assigned ones, and the settings survive
// Effacer and a relaunch. Usage: bun e2e/settings.e2e.ts, after bun run build.
// STEPCAPTURE_SHOTS=<folder> also writes screenshots of the popup and the settings page in each state there.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Page } from "playwright";
import { z } from "zod";

import { checkFolder } from "../src/settings/folder.ts";
import { checks } from "./checks.ts";
import { exportMismatch, launch, popupDriver, readExport, startApp } from "./kit.ts";
import type { Launched } from "./kit.ts";
import { coveredIn, inkIn } from "./pixels.ts";

// Folder names put to Chromium's downloads API, those it accepts and those it answers "Invalid filename" to: the
// settings page must agree with it on each, or it would save a folder every export then fails on.
const FOLDER_TABLE = [
  "stepcapture",
  "recette/lot 1",
  "Recette état/été",
  "a~b",
  "a b",
  "a b",
  "a　b",
  "a b",
  "a.b",
  "x.lnk.txt",
  "x.ini",
  "x.exe",
  "a(b)",
  "a#b",
  "a%b",
  "a&b",
  "a'b",
  "a,b",
  "a;b",
  "a=b",
  "a@b",
  "a[b]",
  "a+b",
  "a!b",
  "é",
  "日本",
  "😀",
  "-a",
  "~/exports",
  "~x",
  "a~",
  ".stepcapture",
  "a/.b",
  "a/ b",
  "a /b",
  "a /b",
  "a​b",
  "a‎b",
  "a‮b",
  "a﻿b",
  "a­b",
  "a\u0085b",
  "a\tb",
  "x.lnk",
  "x.LNK",
  "x.local",
  "x.url",
  "x.scf",
  "x.{a}",
  "desktop.ini",
  "Thumbs.db",
  "con",
  "a.",
];

const shotsFolder = process.env["STEPCAPTURE_SHOTS"] ?? null;
const { check, finish } = checks();

const Stored = z.object({
  settings: z
    .object({ folder: z.string(), maskByDefault: z.boolean(), imageFormat: z.string() })
    .optional(),
});
const ExportedJson = z.object({ steps: z.array(z.object({ shot: z.string().nullable() })) });

async function storedSettings(browser: Launched): Promise<z.infer<typeof Stored>["settings"]> {
  return Stored.parse(await browser.worker.evaluate(() => chrome.storage.local.get("settings")))
    .settings;
}

/** The stored settings once they match, so a browser is never closed before it has written them. */
async function settingsWhere(
  browser: Launched,
  accept: (settings: z.infer<typeof Stored>["settings"]) => boolean,
): Promise<z.infer<typeof Stored>["settings"]> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const settings = await storedSettings(browser);
    if (accept(settings)) {
      return settings;
    }
    await Bun.sleep(100);
  }
  return storedSettings(browser);
}

/** Pauses the service worker in the debugger, as one that does not listen yet; the returned function resumes it. */
async function pauseWorker(browser: Launched): Promise<() => Promise<void>> {
  const targets = z
    .array(z.object({ type: z.string(), webSocketDebuggerUrl: z.string() }))
    .parse(await (await fetch(`http://127.0.0.1:${String(browser.port)}/json/list`)).json());
  const target = targets.find(({ type }) => type === "service_worker");
  if (target === undefined) {
    throw new Error("No service worker to pause.");
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => {
    socket.addEventListener("open", resolve);
  });
  let id = 0;
  const send = (method: string): void => {
    id += 1;
    socket.send(JSON.stringify({ id, method }));
  };
  send("Debugger.enable");
  send("Debugger.pause");
  await Bun.sleep(200);
  return async () => {
    send("Debugger.resume");
    await Bun.sleep(200);
    socket.close();
  };
}

async function pageShot(page: Page, name: string): Promise<void> {
  if (shotsFolder !== null) {
    await page.screenshot({ path: join(shotsFolder, `${name}.png`), fullPage: true });
  }
}

async function openOptions(browser: Launched): Promise<Page> {
  const page = await browser.context.newPage();
  await page.setViewportSize({ width: 760, height: 720 });
  await page.goto(new URL("options.html", browser.worker.url()).href);
  await page.locator("#shortcuts .row").first().waitFor();
  return page;
}

async function downloadsDone(browser: Launched, atLeast: number) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const items = await browser.worker.evaluate(async () =>
      (await chrome.downloads.search({})).map(({ filename, state }) => ({ filename, state })),
    );
    if (items.length >= atLeast && items.every(({ state }) => state === "complete")) {
      return items;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export downloads did not complete.");
}

if (shotsFolder !== null) {
  await mkdir(shotsFolder, { recursive: true });
}
const { server, origin } = startApp();
const first = await launch({ headless: true });
let profile = first.profile;
try {
  const popup = popupDriver(first.worker, first.port);
  const popupShot = async (name: string): Promise<void> => {
    if (shotsFolder !== null) {
      await popup.screenshot(join(shotsFolder, `${name}.png`));
    }
  };
  const app = await first.context.newPage();
  await app.goto(`${origin}/form`);
  await app.bringToFront();
  await popup.open();
  check(
    "with no settings saved, the mask checkbox starts unticked",
    (await popup.run("document.querySelector('#mask').checked")) === false,
  );
  const hintShown = "getComputedStyle(document.querySelector('#mask-limit')).display !== 'none'";
  const hiddenUnticked = (await popup.run(hintShown)) === false;
  const shownTicked =
    (await popup.run(`document.querySelector('#mask').click(), ${hintShown}`)) === true;
  await popupShot("popup-0-mask-ticked");
  const hiddenAgain =
    (await popup.run(`document.querySelector('#mask').click(), ${hintShown}`)) === false;
  check(
    "the hint on what the mask leaves visible shows only while the mask checkbox is ticked",
    hiddenUnticked && shownTicked && hiddenAgain,
  );
  await popupShot("popup-1-before-start");
  const noTranslate = `document.documentElement.lang === "fr" && document.documentElement.translate === false && document.querySelector('meta[name="google"]')?.content === "notranslate"`;
  const popupRefusesTranslation = (await popup.run(noTranslate)) === true;

  const options = await openOptions(first);
  const assigned = await first.worker.evaluate(async () =>
    (await chrome.commands.getAll()).map(({ name, shortcut }) => ({
      name: name ?? "",
      shortcut: shortcut ?? "",
    })),
  );
  const shown = await options.locator("#shortcuts .row").evaluateAll((rows) =>
    rows.map((row) => ({
      name: row instanceof HTMLElement ? (row.dataset["command"] ?? "") : "",
      shortcut: [...row.querySelectorAll("kbd")].map((kbd) => kbd.textContent).join("+"),
      text: row.textContent,
    })),
  );
  check(
    "the settings page shows the keys the browser assigned",
    shown.length === assigned.length &&
      assigned.every(({ name, shortcut }) =>
        shown.some(
          (row) =>
            row.name === name &&
            (shortcut === ""
              ? row.text.includes("Aucun raccourci attribué")
              : row.shortcut === shortcut),
        ),
      ) &&
      assigned.some(({ shortcut }) => shortcut !== ""),
    `${JSON.stringify(assigned)}\n${JSON.stringify(shown)}`,
  );
  const copyRow = await options
    .locator('#shortcuts .row[data-command="copy-element"]')
    .textContent();
  check(
    "the settings page names the copy shortcut",
    copyRow?.startsWith("Capturer un élément") === true,
    String(copyRow),
  );
  check(
    "the settings page starts on the defaults",
    (await options.inputValue("#folder")) === "stepcapture" &&
      (await options.isChecked('input[value="png"]')),
  );
  check(
    "a settings page that got its answer offers no Réessayer",
    !(await options.isVisible("#retry")),
  );
  await pageShot(options, "settings-1-defaults");
  check(
    "the settings page and the popup declare French and refuse the browser's translation",
    (await options.evaluate(noTranslate)) === true && popupRefusesTranslation,
  );

  await options.fill("#folder", "../ailleurs");
  await options.press("#folder", "Enter");
  const refusal = await options.textContent("#folder-error");
  check(
    "a folder outside Downloads is refused, and the page says why",
    (refusal ?? "").includes("doit rester sous Téléchargements") &&
      ((await storedSettings(first))?.folder ?? "stepcapture") === "stepcapture",
    refusal ?? "",
  );
  await pageShot(options, "settings-2-refused-folder");
  const boundary = await options.evaluate(() =>
    chrome.runtime.sendMessage({
      type: "saveSettings",
      settings: { folder: "a/con", maskByDefault: false, imageFormat: "png" },
    }),
  );
  check(
    "the service worker refuses a bad folder itself, whatever page sends it",
    JSON.stringify(boundary).includes("réservé par Windows") &&
      ((await storedSettings(first))?.folder ?? "stepcapture") === "stepcapture",
    JSON.stringify(boundary),
  );

  await options.fill("#folder", "recette/lot 1");
  await options.press("#folder", "Enter");
  await options.check("#mask");
  await options.check('input[value="jpeg"]');
  const saved = await settingsWhere(
    first,
    (settings) => settings?.imageFormat === "jpeg" && settings.maskByDefault,
  );
  check(
    "each change is saved",
    saved?.folder === "recette/lot 1" && saved.maskByDefault && saved.imageFormat === "jpeg",
    JSON.stringify(saved),
  );
  check(
    "the page says the settings are saved",
    (await options.textContent("#saved")) === "Réglages enregistrés.",
  );
  await pageShot(options, "settings-3-saved");

  await options.locator("#folder").fill("");
  await options.locator("#folder").pressSequentially("recette\\lot 2", { delay: 30 });
  const typed = await settingsWhere(first, (settings) => settings?.folder === "recette/lot 2");
  check(
    "a valid folder is saved as it is typed, and the field the tester is in keeps what they typed",
    typed?.folder === "recette/lot 2" &&
      (await options.inputValue("#folder")) === "recette\\lot 2" &&
      (await options.evaluate(() => document.activeElement?.id)) === "folder",
    `${JSON.stringify(typed)} / ${await options.inputValue("#folder")}`,
  );
  await options.locator("#folder").pressSequentially("/..", { delay: 30 });
  await options.uncheck("#mask");
  const alone = await settingsWhere(first, (settings) => settings?.maskByDefault === false);
  check(
    "while the folder is refused, another setting still saves on its own, the folder keeps its stored value and its reason stays shown",
    alone?.maskByDefault === false &&
      alone.folder === "recette/lot 2" &&
      ((await options.textContent("#folder-error")) ?? "") !== "" &&
      ((await options.textContent("#saved")) ?? "").includes("le dossier reste"),
    `${JSON.stringify(alone)} / ${(await options.textContent("#saved")) ?? ""}`,
  );
  await options.fill("#folder", "recette/lot 1");
  await options.press("#folder", "Enter");
  await options.check("#mask");
  await settingsWhere(
    first,
    (settings) => settings?.folder === "recette/lot 1" && settings.maskByDefault,
  );
  await options.close();

  await app.goto(`${origin}/form`);
  await app.bringToFront();
  await popup.open();
  check(
    "the mask default ticks the popup's checkbox",
    (await popup.run("document.querySelector('#mask').checked")) === true,
  );
  const pickCommand = assigned.find(({ name }) => name === "pick-expectation")?.shortcut ?? "";
  await popup.start("Recette dossiers");
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  const pickKeys = String(
    await popup.run(
      `[...document.querySelectorAll('#pick-key kbd')].map((kbd) => kbd.textContent).join('+')`,
    ),
  );
  check(
    "the point button shows its assigned shortcut",
    pickKeys === pickCommand && pickKeys !== "",
    pickKeys,
  );
  const copyCommand = assigned.find(({ name }) => name === "copy-element")?.shortcut ?? "";
  const copyKeys = String(
    await popup.run(
      `[...document.querySelectorAll('#copy-key kbd')].map((kbd) => kbd.textContent).join('+')`,
    ),
  );
  check(
    "the copy button shows its assigned shortcut, during a recording too",
    copyKeys === copyCommand &&
      copyKeys !== "" &&
      (await popup.run("document.querySelector('#copy').checkVisibility()")) === true,
    copyKeys,
  );
  await Bun.sleep(1200);
  // Two writes empty the service worker's settings cache, so the next capture meets it cold.
  await first.worker.evaluate(async (kept) => {
    await chrome.storage.local.set({ settings: { ...kept, imageFormat: "png" } });
    await chrome.storage.local.set({ settings: kept });
  }, saved);
  const search = app.getByLabel("Recherche");
  const searchBox = await search.boundingBox();
  await search.pressSequentially("Dupont", { delay: 60 });
  await search.press("Enter");
  await app.waitForURL(`${origin}/form?q=Dupont`);
  await Bun.sleep(1500);
  const typedShot = await first.worker.evaluate(async () => {
    const { session: recorded } = await chrome.storage.local.get<{
      session: { steps: { kind: string; shot: string | null }[] };
    }>("session");
    const key = recorded.steps.find(({ kind }) => kind === "fill")?.shot ?? null;
    return key === null ? null : String((await chrome.storage.local.get(key))[key]);
  });
  // The recording masks values: the field is covered, by what the page said of its fields as it was left. That the
  // capture comes before the page changes is read in an unmasked recording (`e2e/extension.e2e.ts`).
  const typedInk = await inkIn(app, typedShot, searchBox);
  const covered = await coveredIn(app, typedShot, searchBox);
  check(
    "with a cold settings cache, a field left with Enter is captured as JPEG, its value covered",
    typedInk === 0 && covered > 0 && (typedShot ?? "").startsWith("data:image/jpeg"),
    `${String(typedInk)} dark pixels and ${String(covered)} covered ones in the field; ${(typedShot ?? "none").slice(0, 30)}`,
  );
  await app.getByLabel("Nom").fill("Dupont");
  await app.locator('form[action="/done"] button[type=submit]').click();
  await app.waitForURL(`${origin}/done`);
  await Bun.sleep(1500);
  await app.locator(".badge").click();
  await Bun.sleep(1500);
  await popup.open();
  // The popup asks the service worker for the recording once open: its lines come after that answer.
  await popup.waitText("#steps", (text) => text.includes("En attente"));
  const detail = String(
    await popup.run(
      `[...document.querySelectorAll('#steps .detail')].map((line) => line.textContent).join(' | ')`,
    ),
  );
  check(
    "a masked recording lists the typed value masked, and a table click by row and column",
    detail.includes("« •••• »") &&
      detail.includes("ligne 2, colonne Statut") &&
      !detail.includes("Dupont"),
    detail,
  );
  await popupShot("popup-2-recording");
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  check(
    "ended, the popup offers export and resume, not pointing",
    (await popup.visible("#export")) &&
      (await popup.visible("#resume")) &&
      !(await popup.visible("#pick")) &&
      !(await popup.visible("#stop")),
  );
  await popupShot("popup-3-ended");
  await popup.click("#export");
  const notice = await popup.waitText("#exported", (text) => text.startsWith("Exporté"));
  await popupShot("popup-4-exported");
  const files = await downloadsDone(first, 1);
  const root = join(first.downloads, "recette", "lot 1");
  const zipPath = files[0]?.filename ?? "";
  check(
    "the export lands in the chosen folder under the test profile's downloads, as one zip",
    files.length === 1 &&
      zipPath.startsWith(`${root}/`) &&
      zipPath.endsWith(".zip") &&
      notice === `Exporté : ${zipPath}`,
    `${notice}\n${files.map(({ filename }) => filename).join("\n")}`,
  );
  const zip = await readExport(zipPath);
  const images = [...zip.entries.keys()].filter((name) => /^step-\d+\./u.test(name));
  const jpeg = zip.entries.get(images[0] ?? "") ?? new Uint8Array(0);
  const { markdown } = zip;
  const json = ExportedJson.parse(JSON.parse(zip.json));
  check(
    "JPEG gives JPEG files, named .jpg, which are those steps.md cites",
    images.length > 0 &&
      images.every((name) => name.endsWith(".jpg")) &&
      jpeg[0] === 0xff &&
      jpeg[1] === 0xd8 &&
      exportMismatch(zip) === "",
    `${[...zip.entries.keys()].join(", ")} ${exportMismatch(zip)}`,
  );
  check(
    "steps.md and steps.json name the JPEG files",
    markdown.includes("![step 1](step-01.jpg)") &&
      json.steps.every(({ shot }) => shot === null || shot.endsWith(".jpg")) &&
      json.steps[0]?.shot === "step-01.jpg",
  );

  await first.worker.evaluate(async () => {
    const { session: recorded } = await chrome.storage.local.get<{ session: { steps: unknown[] } }>(
      "session",
    );
    const steps = Array.from({ length: 36 }, () => recorded.steps[1]);
    await chrome.storage.local.set({ session: { ...recorded, steps } });
  });
  await app.bringToFront();
  await popup.open();
  await popup.waitText("#summary", (text) => text.includes("36 étapes"));
  const exportPlace = Number(
    await popup.run(
      `[...document.querySelectorAll('button, input, a[href]')].filter((element) => !element.closest('[hidden]') && !element.disabled).indexOf(document.querySelector('#export'))`,
    ),
  );
  check(
    "with 36 steps, the main action is still among the first Tab stops",
    exportPlace >= 0 && exportPlace <= 3,
    String(exportPlace),
  );
  await popupShot("popup-7-long-recording");
  await first.worker.evaluate(async () => {
    await chrome.storage.local.set({
      settings: { folder: "recette/lot 1", maskByDefault: true, imageFormat: "gif" },
    });
  });
  await popup.click("#export");
  const failed = await popup.waitText("#error", (text) => text !== "").catch(() => "");
  check(
    "an export that fails says so in the popup, with its cause",
    failed.startsWith("L'export a échoué") && failed.includes("imageFormat"),
    failed,
  );
  await first.worker.evaluate(async (kept) => {
    await chrome.storage.local.set({ settings: kept });
  }, saved);
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  let keys = ["pending"];
  for (let attempt = 0; attempt < 25 && keys.join() !== "settings"; attempt += 1) {
    await Bun.sleep(200);
    keys = await first.worker.evaluate(async () =>
      Object.keys(await chrome.storage.local.get(null)),
    );
  }
  check(
    "Effacer removes the recording and keeps only the settings",
    keys.join() === "settings",
    keys.join(", "),
  );
  await app.bringToFront();
  await popup.open();
  check(
    "after Effacer, the popup starts again with the mask ticked",
    (await popup.visible("#start-form")) &&
      (await popup.run("document.querySelector('#mask').checked")) === true,
  );

  await first.worker.evaluate(async () => {
    await chrome.storage.local.set({ session: { name: "Ancienne", steps: [{ kind: "click" }] } });
  });
  await app.bringToFront();
  await popup.open();
  await popup.waitText("#summary", (text) => text === "Enregistrement illisible");
  check(
    "an unreadable recording shows its error and offers only Effacer",
    (await popup.text("#error")) !== "" &&
      (await popup.visible("#clear")) &&
      !(await popup.visible("#start-form")) &&
      !(await popup.visible("#export")) &&
      !(await popup.visible("#stop")),
  );
  await popupShot("popup-5-unreadable");
  await popup.click("#clear");
  // The browser is closed only once Effacer is done: the next launch on this profile must find no recording.
  let cleared = false;
  for (let attempt = 0; attempt < 50 && !cleared; attempt += 1) {
    await Bun.sleep(100);
    cleared = await first.worker.evaluate(
      async () => (await chrome.storage.local.get("session"))["session"] === undefined,
    );
  }
  check("Effacer removes an unreadable recording", cleared);
  await settingsWhere(first, (settings) => settings?.imageFormat === "jpeg");
  await first.context.close();

  const second = await launch({ headless: true, profile });
  profile = second.profile;
  try {
    const reopened = await openOptions(second);
    check(
      "the settings survive a relaunch on the same profile",
      (await reopened.inputValue("#folder")) === "recette/lot 1" &&
        (await reopened.isChecked("#mask")) &&
        (await reopened.isChecked('input[value="jpeg"]')),
      await reopened.inputValue("#folder"),
    );
    const answers = await second.worker.evaluate(async (names) => {
      const out: { name: string; accepted: boolean }[] = [];
      for (const name of names) {
        const accepted = await chrome.downloads
          .download({
            url: "data:text/plain,x",
            filename: `table/${name}/probe.txt`,
            saveAs: false,
          })
          .then(
            () => true,
            () => false,
          );
        out.push({ name, accepted });
      }
      return out;
    }, FOLDER_TABLE);
    const landed = await downloadsDone(second, answers.filter(({ accepted }) => accepted).length);
    const exact = answers.map(({ name, accepted }) => ({
      name,
      lands:
        accepted &&
        landed.some(
          ({ filename }) => filename === join(second.downloads, "table", name, "probe.txt"),
        ),
    }));
    const disagree = exact.filter(({ name, lands }) => checkFolder(name).ok !== lands);
    check(
      "the settings accept exactly the folder names whose file Chromium writes under that very name",
      disagree.length === 0 &&
        exact.some(({ lands }) => lands) &&
        exact.some(({ lands }) => !lands),
      disagree
        .map(
          ({ name, lands }) =>
            `${JSON.stringify(name)}: Chromium ${lands ? "writes it" : "refuses or renames it"}`,
        )
        .join("\n"),
    );
    const refusedOnPage: string[] = [];
    for (const name of ["~/exports", "x.lnk", "a/ b", "a\u200Bb"]) {
      await reopened.fill("#folder", name);
      await reopened.press("#folder", "Enter");
      if ((await reopened.textContent("#folder-error")) === "") {
        refusedOnPage.push(name);
      }
    }
    check(
      "the settings page refuses a name Chromium refuses, and keeps the stored folder",
      refusedOnPage.length === 0 && (await storedSettings(second))?.folder === "recette/lot 1",
      refusedOnPage.join(", "),
    );
    await second.worker.evaluate(async () => {
      await chrome.storage.local.set({ settings: { folder: "../x", maskByDefault: "oui" } });
    });
    await reopened.reload();
    await reopened.locator("#shortcuts .row").first().waitFor();
    const unreadable = (await reopened.textContent("#load-error")) ?? "";
    check(
      "unreadable stored settings are said on the settings page in one French sentence",
      unreadable.startsWith("Les réglages ne se lisent plus") && !unreadable.includes("✖"),
      unreadable,
    );
    await pageShot(reopened, "settings-4-unreadable");
    const page = await second.context.newPage();
    await page.goto(`${origin}/form`);
    await page.bringToFront();
    const again = popupDriver(second.worker, second.port);
    await again.open();
    await Bun.sleep(300);
    const problem = (await again.text("#settings-problem p")).replaceAll(/\s+/gu, " ").trim();
    check(
      "unreadable stored settings block starting in the popup, said in one French sentence with the way out",
      (await again.visible("#settings-problem")) &&
        (await again.visible("#fix-settings")) &&
        (await again.run("document.querySelector('#start').disabled")) === true &&
        problem.startsWith("Les réglages ne se lisent plus") &&
        !problem.includes("✖"),
      problem,
    );
    if (shotsFolder !== null) {
      await again.screenshot(join(shotsFolder, "popup-6-unreadable-settings.png"));
    }
    await again.click("#fix-settings");
    let activeUrl = "";
    for (let attempt = 0; attempt < 25 && !activeUrl.endsWith("/options.html"); attempt += 1) {
      await Bun.sleep(200);
      activeUrl = await second.worker.evaluate(
        async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.url ?? "",
      );
    }
    check(
      "Ouvrir les réglages, in the blocked popup, brings the settings page to the front",
      activeUrl.endsWith("/options.html"),
      activeUrl,
    );
    await page.bringToFront();
    await again.open();
    const forced = await again.run(
      `chrome.runtime.sendMessage({ type: "start", name: "x", maskValues: false }).then((reply) => JSON.stringify(reply))`,
    );
    check(
      "the service worker refuses to start while the settings do not read",
      String(forced).includes('"ok":false') &&
        (await second.worker.evaluate(
          async () => (await chrome.storage.local.get("session"))["session"] === undefined,
        )),
      String(forced),
    );
    await second.worker.evaluate(async () => {
      await chrome.storage.local.set({ session: { name: "Ancienne", steps: [{ kind: "click" }] } });
    });
    await page.bringToFront();
    await again.open();
    await again.waitText("#summary", (text) => text === "Enregistrement illisible");
    check(
      "an unreadable recording and unreadable settings are both said",
      (await again.visible("#settings-problem")) && (await again.text("#error")) !== "",
    );
    await again.click("#clear");
    await reopened.bringToFront();
    await reopened.check("#mask");
    const rewritten = await settingsWhere(second, (settings) => settings?.maskByDefault === true);
    await page.bringToFront();
    await again.open();
    await Bun.sleep(300);
    check(
      "saving from the settings page rewrites them, and the popup offers to start again",
      rewritten?.folder === "stepcapture" &&
        !(await again.visible("#settings-problem")) &&
        (await again.run("document.querySelector('#start').disabled")) === false,
      JSON.stringify(rewritten),
    );

    const resumeLater = await pauseWorker(second);
    const late = await second.context.newPage();
    await late.goto(new URL("options.html", second.worker.url()).href);
    await Bun.sleep(2500);
    await resumeLater();
    await late
      .waitForFunction(
        () => (document.querySelector("#folder") as HTMLInputElement | null)?.value !== "",
        null,
        { timeout: 8000 },
      )
      .catch(() => {});
    check(
      "a settings page that asks before the worker answers gets its answer once it does, with no error",
      (await late.inputValue("#folder")) === "stepcapture" &&
        ((await late.textContent("#load-error")) ?? "") === "",
      `${await late.inputValue("#folder")} / ${(await late.textContent("#load-error")) ?? ""}`,
    );
    await late.close();

    const resumeNever = await pauseWorker(second);
    const deaf = await second.context.newPage();
    await deaf.goto(new URL("options.html", second.worker.url()).href);
    await deaf
      .waitForFunction(() => document.querySelector("#load-error")?.textContent !== "", null, {
        timeout: 12000,
      })
      .catch(() => {});
    const deafText = (await deaf.textContent("#load-error")) ?? "";
    const deafPopup = await second.context.newPage();
    await deafPopup.goto(new URL("popup.html", second.worker.url()).href);
    await deafPopup
      .waitForFunction(() => document.querySelector("#no-answer-text")?.textContent !== "", null, {
        timeout: 12000,
      })
      .catch(() => {});
    const popupDeaf =
      (await deafPopup.isVisible("#no-answer")) &&
      (await deafPopup.isHidden("#settings-problem")) &&
      (await deafPopup.isHidden("#start-form")) &&
      ((await deafPopup.textContent("#summary")) ?? "") !== "Enregistrement illisible";
    check(
      "a worker that never answers is said as such, never as unreadable settings or recording, on the page and in the popup",
      deafText.startsWith("L'extension ne répond pas") &&
        (await deaf.isHidden("#settings-form")) &&
        (await deaf.isVisible("#retry")) &&
        popupDeaf,
      deafText,
    );
    if (shotsFolder !== null) {
      await deafPopup.setViewportSize({ width: 412, height: 260 });
      await deafPopup.screenshot({ path: join(shotsFolder, "popup-8-no-answer.png") });
      await deaf.screenshot({
        path: join(shotsFolder, "settings-6-no-answer.png"),
        fullPage: true,
      });
    }
    await resumeNever();
    await deaf.click("#retry");
    await deaf
      .waitForFunction(
        () => (document.querySelector("#folder") as HTMLInputElement | null)?.value !== "",
        null,
        { timeout: 8000 },
      )
      .catch(() => {});
    check(
      "Réessayer, once the worker answers, fills the settings page",
      (await deaf.inputValue("#folder")) === "stepcapture",
    );
    await deaf.close();
    await deafPopup.close();

    const client = await second.context.newCDPSession(page);
    const contexts: { id: number; name: string }[] = [];
    client.on("Runtime.executionContextCreated", ({ context }) => {
      contexts.push({ id: context.id, name: context.name });
    });
    await client.send("Runtime.enable");
    await Bun.sleep(300);
    const recorder = contexts.find(({ name }) => name === "Stepcapture");
    const fromPage =
      recorder === undefined
        ? "no content-script context"
        : String(
            (
              await client.send("Runtime.evaluate", {
                contextId: recorder.id,
                awaitPromise: true,
                returnByValue: true,
                expression: `chrome.runtime.sendMessage({ type: "saveSettings", settings: { folder: "pris", maskByDefault: true, imageFormat: "png" } }).then((reply) => JSON.stringify(reply))`,
              })
            ).result.value,
          );
    check(
      "a page's content script cannot ask what only the extension's pages may",
      fromPage.includes("Only the extension's own pages") &&
        (await storedSettings(second))?.folder === "stepcapture",
      fromPage,
    );
  } finally {
    await second.context.close();
  }

  // Another extension installed first holds every key: the browser then leaves Stepcapture's unassigned.
  const blocker = await mkdtemp(join(tmpdir(), "stepcapture-blocker-"));
  await writeFile(
    join(blocker, "manifest.json"),
    JSON.stringify({
      manifest_version: 3,
      name: "Holds the keys",
      version: "1",
      commands: {
        a: { suggested_key: { default: "Alt+Shift+S" }, description: "a" },
        b: { suggested_key: { default: "Alt+Shift+E" }, description: "b" },
        c: { suggested_key: { default: "Alt+Shift+F" }, description: "c" },
      },
    }),
  );
  const held = await launch({
    headless: true,
    extension: `${blocker},${join(import.meta.dir, "../dist")}`,
  });
  try {
    const keysPage = await openOptions(held);
    const rows = await keysPage.locator("#shortcuts .row").allTextContents();
    const unassigned = await held.worker.evaluate(async () =>
      (await chrome.commands.getAll()).every(({ shortcut }) => (shortcut ?? "") === ""),
    );
    const app2 = await held.context.newPage();
    await app2.goto(`${origin}/form`);
    await app2.bringToFront();
    const heldPopup = popupDriver(held.worker, held.port);
    await heldPopup.open();
    check(
      "keys another extension holds read as not assigned, on the settings page and on the popup's buttons",
      unassigned &&
        rows.length === 3 &&
        rows.every((row) => row.includes("Aucun raccourci attribué")) &&
        (await heldPopup.run("document.querySelectorAll('#pick-key kbd').length")) === 0 &&
        (await heldPopup.run("document.querySelector('#pick').title")) ===
          "Aucun raccourci attribué" &&
        (await heldPopup.run("document.querySelectorAll('#copy-key kbd').length")) === 0 &&
        (await heldPopup.run("document.querySelector('#copy').title")) ===
          "Aucun raccourci attribué",
      rows.join(" | "),
    );
    await pageShot(keysPage, "settings-5-keys-unassigned");
  } finally {
    await held.context.close();
    await rm(held.profile, { recursive: true, force: true });
    await rm(blocker, { recursive: true, force: true });
  }
} finally {
  await first.context.close().catch(() => {});
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

finish();
