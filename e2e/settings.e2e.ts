// The settings page and what each setting changes, through the real options page and the real popup: a refused
// folder says why, the export lands in the chosen folder, JPEG gives JPEG files that steps.md and steps.json name,
// the mask default ticks the popup's checkbox, the shortcuts shown are the assigned ones, and the settings survive
// Effacer and a relaunch. Usage: bun e2e/settings.e2e.ts, after bun run build.
// STEPCAPTURE_SHOTS=<folder> also writes screenshots of the popup and the settings page in each state there.
import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import type { Page } from "playwright";
import { z } from "zod";

import { launch, popupDriver, startApp } from "./kit.ts";
import type { Launched } from "./kit.ts";

const shotsFolder = process.env["STEPCAPTURE_SHOTS"] ?? null;
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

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
  await popupShot("popup-1-before-start");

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
  check(
    "the settings page starts on the defaults",
    (await options.inputValue("#folder")) === "stepcapture" &&
      (await options.isChecked('input[value="png"]')),
  );
  await pageShot(options, "settings-1-defaults");

  await options.fill("#folder", "../ailleurs");
  await options.press("#folder", "Enter");
  const refusal = await options.textContent("#folder-error");
  check(
    "a folder outside Downloads is refused, and the page says why",
    (refusal ?? "").includes("doit rester sous Téléchargements") &&
      (await storedSettings(first)) === undefined,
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
      (await storedSettings(first)) === undefined,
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
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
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
  await Bun.sleep(1200);
  await app.getByLabel("Nom").fill("Dupont");
  await app.locator('form[action="/done"] button[type=submit]').click();
  await app.waitForURL(`${origin}/done`);
  await Bun.sleep(1500);
  await app.locator(".badge").click();
  await Bun.sleep(1500);
  await popup.open();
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
  const notice = await popup.waitText("#notice", (text) => text.startsWith("Exporté"));
  await popupShot("popup-4-exported");
  const files = await downloadsDone(first, 3);
  const root = join(first.downloads, "recette", "lot 1");
  check(
    "the export lands in the chosen folder under the test profile's downloads",
    files.every(({ filename }) => filename.startsWith(`${root}/`)) &&
      notice.includes("Téléchargements/recette/lot 1/"),
    `${notice}\n${files.map(({ filename }) => filename).join("\n")}`,
  );
  const [folder] = await readdir(root);
  const exported = await readdir(join(root, folder ?? ""));
  const images = exported.filter((name) => /^step-\d+\./u.test(name));
  const jpeg = await readFile(join(root, folder ?? "", images[0] ?? ""));
  const markdown = await readFile(join(root, folder ?? "", "steps.md"), "utf8");
  const json = ExportedJson.parse(
    JSON.parse(await readFile(join(root, folder ?? "", "steps.json"), "utf8")),
  );
  check(
    "JPEG gives JPEG files, named .jpg",
    images.length > 0 &&
      images.every((name) => name.endsWith(".jpg")) &&
      jpeg[0] === 0xff &&
      jpeg[1] === 0xd8,
    exported.join(", "),
  );
  check(
    "steps.md and steps.json name the JPEG files",
    markdown.includes("![step 1](step-01.jpg)") &&
      json.steps.every(({ shot }) => shot === null || shot.endsWith(".jpg")) &&
      json.steps[0]?.shot === "step-01.jpg",
  );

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
    await second.worker.evaluate(async () => {
      await chrome.storage.local.set({ settings: { folder: "../x", maskByDefault: "oui" } });
    });
    await reopened.reload();
    await reopened.locator("#shortcuts .row").first().waitFor();
    const unreadable = (await reopened.textContent("#load-error")) ?? "";
    check(
      "unreadable stored settings are said on the settings page",
      unreadable.startsWith("Réglages illisibles"),
      unreadable,
    );
    await pageShot(reopened, "settings-4-unreadable");
    const page = await second.context.newPage();
    await page.goto(`${origin}/form`);
    await page.bringToFront();
    const again = popupDriver(second.worker, second.port);
    await again.open();
    const said = await again.waitText("#error", (text) => text !== "").catch(() => "");
    check(
      "unreadable stored settings are said in the popup, which still offers to start",
      said.startsWith("Réglages illisibles") && (await again.visible("#start-form")),
      said,
    );
    if (shotsFolder !== null) {
      await again.screenshot(join(shotsFolder, "popup-6-unreadable-settings.png"));
    }
  } finally {
    await second.context.close();
  }
} finally {
  await first.context.close().catch(() => {});
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
