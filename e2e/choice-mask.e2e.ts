// What names a chosen option beyond its text stays out of a masked recording, in Playwright's Chromium with the
// unpacked extension, on the kit's `/choices` page: a country list as intl-tel-input renders it (codes, flag class,
// image `alt`, the option's id named again by the field that shows the choice), a language picker built from links, a
// select whose `data-value` is not its label, a list grouped under headings, a page title that repeats the name typed, a summary that repeats the
// country chosen. Recorded with values masked: the steps in storage, a copied element card, steps.md and steps.json in
// the export zip on disk, and a replay of that zip with scripts/replay.ts. Then recorded again unmasked, where every
// attribute reads as the page wrote it.
// Usage: bun e2e/choice-mask.e2e.ts (after bun run build); STEPCAPTURE_SHOTS=<folder> writes there the masked
// export's steps.md and steps.json, the card, and the unmasked steps.json.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Page } from "playwright";

import { SessionSchema } from "../src/export/session.ts";
import type { Session } from "../src/export/session.ts";
import { exportMismatch, launch, popupDriver, readExport, startApp } from "./kit.ts";

const NAME = "Nom-Titre-6021";
// What says which country, language or level was chosen, or which the others were, as the page writes it.
const NAMING = [
  NAME,
  "Suisse",
  "France",
  "Allemagne",
  "Drapeau",
  "item-ch",
  "item-fr",
  "item-de",
  "iti__ch",
  "iti__fr",
  "/flags/",
  "+41",
  "+33",
  '="ch"',
  "='ch'",
  '\\"ch\\"',
  '\\"41\\"',
  "/lang/",
  "Rumantsch",
  "Italiano",
  "niveau-bas",
  "niveau-moyen",
  "niveau-eleve",
  "Élevé",
  "Italie",
  "Autriche",
  "Belgique",
  "item-at",
  "iti__at",
  "+43",
  "+39",
  "flags/at",
  // A list grouped as MUI groups an autocomplete's options: the group's heading names part of the choice (#46).
  "Quorvantes",
  "Brelandes",
  "Quimbrelle",
  "Quaxeline",
  "Braskovane",
];
// The page's load, then each action.
const STEPS = 13;

const shotsFolder = process.env["STEPCAPTURE_SHOTS"] ?? null;
const { server, origin } = startApp();
const { context, worker, port, profile } = await launch({ headless: true });
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
const popup = popupDriver(worker, port);
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

const shown = (text: string): string[] => NAMING.filter((one) => text.includes(one));

async function session(): Promise<Session | null> {
  const stored: unknown = await worker.evaluate(async () => {
    const { session: recording } = await chrome.storage.local.get("session");
    return recording ?? null;
  });
  return SessionSchema.nullable().parse(stored);
}

/** The recording once no step has arrived for a while: each step waits for its screenshot. */
async function settled(): Promise<Session | null> {
  let count = -1;
  for (let quiet = 0; quiet < 3;) {
    await Bun.sleep(600);
    const now = (await session())?.steps.length ?? 0;
    quiet = now === count ? quiet + 1 : 0;
    count = now;
  }
  return session();
}

/** The count of steps in storage reaches `count`: a capture shows the state of the step it belongs to. */
async function stepsReach(count: number): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (((await session())?.steps.length ?? 0) >= count) {
      return;
    }
    await Bun.sleep(100);
  }
}

async function record(app: Page, masked: boolean): Promise<Session | null> {
  await app.goto(`${origin}/choices`);
  await app.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = ${String(masked)}, 1`);
  await popup.start(masked ? "Choix masqués" : "Choix en clair");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();
  await app.getByLabel("Nom").fill(NAME);
  await app.locator("#pays").click();
  await stepsReach(3);
  // The country's name inside its option, as a tester clicks it.
  await app.locator("#iti-0__item-ch .iti__country-name").click();
  await stepsReach(4);
  await app.locator("#langue").click();
  await stepsReach(5);
  await app.getByRole("option", { name: "Rumantsch" }).click();
  await stepsReach(6);
  await app.locator("#niveau").click();
  await stepsReach(7);
  await app.getByRole("option", { name: "Élevé" }).click();
  await stepsReach(8);
  // A country chosen with the keyboard: the list takes the focus as it opens, an arrow moves it, Enter chooses.
  await app.locator("#livraison").click();
  await stepsReach(9);
  await app.keyboard.press("ArrowDown");
  await app.keyboard.press("Enter");
  await stepsReach(10);
  // An option of a grouped list, under its group's heading.
  await app.locator("#service").click();
  await stepsReach(11);
  await app.getByRole("option", { name: "Quimbrelle" }).click();
  await stepsReach(12);
  return settled();
}

async function copiedCard(app: Page): Promise<string> {
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}/*` });
    if (tab?.id === undefined) {
      throw new Error("No test tab.");
    }
    await chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 });
  }, origin);
  await Bun.sleep(200);
  await app.getByRole("button", { name: "Valider" }).click();
  let card = "";
  for (let attempt = 0; attempt < 50 && !card.startsWith("## Element:"); attempt += 1) {
    await Bun.sleep(100);
    card = await app.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  }
  return card;
}

async function exportedZip(): Promise<string> {
  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  await popup.click("#export");
  await popup.waitText("#exported", (text) => text.startsWith("Exporté"));
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const [last] = await worker.evaluate(async () =>
      (await chrome.downloads.search({ orderBy: ["-startTime"], limit: 1 })).map(
        ({ filename, state }) => ({ filename, state }),
      ),
    );
    if (last !== undefined && last.state === "complete") {
      return last.filename;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export download did not complete.");
}

try {
  const app = await context.newPage();
  await record(app, true);
  const card = await copiedCard(app);
  // A second click on the pointed element within GESTURE_MS (src/recorder/pointing.ts) is the rest of the pointing gesture.
  await Bun.sleep(700);
  await app.getByRole("button", { name: "Valider" }).click();
  const recorded = await settled();
  const steps = recorded?.steps ?? [];
  check(
    "every action is one step",
    steps.length === STEPS,
    steps.map(({ kind, target }) => `${kind} ${target?.description.openingTag ?? ""}`).join("\n"),
  );
  const stored = JSON.stringify(recorded);
  check(
    "no chosen option is named in the recording: codes, flag, image, link, data-value, nor the options around it",
    shown(stored).length === 0,
    shown(stored).join(", "),
  );
  check(
    "the option's codes are there, masked: the step still says what the page wrote",
    steps[3]?.target?.description.openingTag.includes('data-country-code="••••"') === true &&
      steps[3].target.block.html.includes('alt="••••"') &&
      steps[7]?.target?.description.openingTag.includes('data-value="••••"') === true &&
      steps[5]?.target?.description.openingTag.includes('href="••••"') === true,
    JSON.stringify([3, 5, 7].map((index) => steps[index]?.target?.description.openingTag)),
  );
  check(
    "a country chosen with the keyboard is a click on its option, its codes masked as a click's are",
    steps[9]?.kind === "click" &&
      steps[9].target?.description.openingTag.includes('data-country-code="••••"') === true &&
      steps[9].target.block.html.includes('alt="••••"'),
    JSON.stringify(steps[9]?.target?.description),
  );
  check(
    "an option of a grouped list: its group's heading is masked in its DOM block and scopes none of its candidates",
    steps[11]?.kind === "click" &&
      steps[11].target?.block.html.includes('<div class="group-label">••••</div>') === true &&
      steps[11].target.xpaths.every(({ xpath }) => !xpath.includes("••••")),
    JSON.stringify(steps[11]?.target),
  );
  check(
    "a country chosen is masked where the page shows it again, in the summary",
    steps[12]?.target?.block.html.includes("Pays choisi : ••••") === true,
    steps[12]?.target?.block.html ?? "",
  );
  check(
    "the page title that repeats the name typed is masked, in each step after it",
    steps.slice(1).every(({ title }) => title === "Dossier de ••••"),
    JSON.stringify(steps.map(({ title }) => title)),
  );
  check(
    "a copied element card masks the title and the choices too",
    card.startsWith('## Element: button "Valider"') &&
      card.includes('· "Dossier de ••••"') &&
      shown(card).length === 0,
    card,
  );

  const zip = await readExport(await exportedZip());
  check("the zip holds the images steps.md cites", exportMismatch(zip) === "", exportMismatch(zip));
  const { markdown, json } = zip;
  if (shotsFolder !== null) {
    await mkdir(shotsFolder, { recursive: true });
    await writeFile(join(shotsFolder, "choices-masked-steps.md"), markdown);
    await writeFile(join(shotsFolder, "choices-masked-steps.json"), json);
    await writeFile(join(shotsFolder, "choices-card.md"), card);
  }
  check(
    "steps.md and steps.json on disk name no choice",
    shown(markdown).length === 0 && shown(json).length === 0,
    [...shown(markdown), ...shown(json)].join(", "),
  );
  const child = Bun.spawn(
    ["bun", join(import.meta.dir, "../scripts/replay.ts"), zip.path, "--base-url", origin],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const output = `${stdout}${stderr}`;
  const summary = output.trimEnd().split("\n").at(-1)?.split(" · ") ?? [];
  check(
    "the masked export replays: every step is found again",
    exitCode === 0 &&
      summary.includes(`${String(STEPS)} of ${String(STEPS)} steps replayed`) &&
      summary.includes("0 lost steps"),
    output,
  );

  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await record(app, false);
  await app.getByRole("button", { name: "Valider" }).click();
  const clear = await settled();
  const plain = JSON.stringify(clear);
  if (shotsFolder !== null) {
    await writeFile(join(shotsFolder, "choices-unmasked-session.json"), plain);
  }
  check(
    "without the mask, the same steps read every attribute as the page wrote it",
    (clear?.steps.length ?? 0) === STEPS &&
      clear?.steps[3]?.target?.description.openingTag.includes('data-country-code="ch"') === true &&
      plain.includes('alt=\\"Drapeau Suisse\\"') &&
      plain.includes("/lang/rm") &&
      plain.includes('data-value=\\"niveau-eleve\\"') &&
      plain.includes("Quorvantes") &&
      clear.steps.at(-1)?.title === `Dossier de ${NAME}` &&
      clear.steps.at(-1)?.target?.block.html.includes("Pays choisi : Suisse") === true,
    plain.slice(0, 3000),
  );
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
