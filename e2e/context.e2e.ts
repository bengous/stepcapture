// The structures around a recorded element, in Playwright's Chromium with the unpacked extension, on a page built as
// Angular Material renders it (e2e/material-app.ts): tabs, a list of attachments with a confirmation dialog, a
// virtualised listbox, a menu and a select whose panels sit in the overlay at the end of `body`, a dialog holding a
// form, a radio group, a fieldset and a select. Values are masked. Each step's `context` in storage, the popup's
// lines, a copied element card, steps.md and steps.json on disk, and a replay of the export with scripts/replay.ts.
// Usage: bun e2e/context.e2e.ts (after bun run build); STEPCAPTURE_SHOTS=<folder> writes there the popup's step list,
// the copied card, and the export's steps.md and steps.json.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { SessionSchema } from "../src/session.ts";
import type { Session } from "../src/session.ts";
import { launch, popupDriver, startApp } from "./kit.ts";

const shotsFolder = process.env["STEPCAPTURE_SHOTS"] ?? null;
const { server, origin } = startApp();
const { context, worker, port, profile, downloads } = await launch({ headless: true });
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
const popup = popupDriver(worker, port);
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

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

async function downloadsDone(atLeast: number) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const items = await worker.evaluate(async () =>
      (await chrome.downloads.search({})).map(({ filename, state }) => ({ filename, state })),
    );
    if (items.length >= atLeast && items.every(({ state }) => state === "complete")) {
      return items;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export downloads did not complete.");
}

const SUPPRIMER = "Supprimer la pièce jointe ?";
const CONFIRM_DIALOG = { kind: "dialog", role: "alertdialog", name: SUPPRIMER, heading: "" };
const CREATE_DIALOG = { kind: "dialog", role: "dialog", name: "Nouveau dossier", heading: "" };
const ATTACHMENT = {
  kind: "list",
  role: "list",
  name: "Pièces jointes",
  owner: null,
  item: { index: 2, of: 3, text: "contrat.pdf •••• Supprimer" },
};

/** What each step's `context` must be, by the order of the steps. */
const EXPECTED: readonly (readonly [string, readonly unknown[]])[] = [
  ["navigate", []],
  [
    "click tab Pièces",
    [
      {
        kind: "list",
        role: "tablist",
        name: "Dossier",
        owner: null,
        item: { index: 2, of: 3, text: "" },
      },
    ],
  ],
  ["fill the comment of an attachment, masked in the item's text", [ATTACHMENT]],
  ["click Supprimer in that attachment", [ATTACHMENT]],
  ["click Confirmer in the confirmation dialog", [CONFIRM_DIALOG]],
  [
    "click an option of a virtualised listbox",
    [
      {
        kind: "list",
        role: "listbox",
        name: "Communes",
        owner: null,
        item: { index: 42, of: 312, text: "" },
      },
    ],
  ],
  ["click the menu trigger", []],
  [
    "click a menu item in the overlay, named after its trigger",
    [
      {
        kind: "list",
        role: "menu",
        name: "",
        owner: { role: "button", name: "Actions" },
        item: { index: 2, of: 2, text: "" },
      },
    ],
  ],
  ["click Nouveau dossier", []],
  ["fill a field of the dialog's form, the form named as its dialog left out", [CREATE_DIALOG]],
  [
    "check a radio of a radio group",
    [CREATE_DIALOG, { kind: "group", role: "radiogroup", name: "Type de dossier" }],
  ],
  ["click the select's trigger", [CREATE_DIALOG]],
  [
    "click an option of the select's overlay panel, followed back into the dialog",
    [
      CREATE_DIALOG,
      {
        kind: "list",
        role: "listbox",
        name: "Canton",
        owner: { role: "combobox", name: "Canton" },
        item: { index: 2, of: 3, text: "" },
      },
    ],
  ],
  [
    "check a checkbox of a fieldset",
    [CREATE_DIALOG, { kind: "group", role: "group", name: "Pièces à joindre" }],
  ],
  ["click the dialog's submit button", [CREATE_DIALOG]],
  ["click the inline select's trigger", []],
  [
    "click an option of a select panel inserted after its trigger",
    [
      {
        kind: "list",
        role: "listbox",
        name: "Statut",
        owner: { role: "combobox", name: "Statut" },
        item: { index: 2, of: 3, text: "" },
      },
    ],
  ],
];

try {
  const app = await context.newPage();
  await app.goto(`${origin}/dossier`);
  await app.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = true, 1`);
  await popup.start("Dossier Material");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();

  await app.getByRole("tab", { name: "Pièces" }).click();
  await app.getByLabel("Commentaire").fill("confidentiel");
  await app.locator(".attachments li").nth(1).getByRole("button", { name: "Supprimer" }).click();
  await app.getByRole("alertdialog").waitFor();

  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}/*` });
    if (tab?.id === undefined) {
      throw new Error("No test tab.");
    }
    await chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 });
  }, origin);
  await Bun.sleep(200);
  const confirmBox = await app.locator(".confirm").boundingBox();
  if (confirmBox === null) {
    throw new Error("Confirmer is not on screen.");
  }
  await app.mouse.click(confirmBox.x + confirmBox.width / 2, confirmBox.y + confirmBox.height / 2);
  let card = "";
  for (let attempt = 0; attempt < 50 && !card.startsWith("## Element:"); attempt += 1) {
    await Bun.sleep(100);
    card = await app.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  }
  check(
    "a copied element card says which dialog the element is in",
    card.startsWith('## Element: button "Confirmer"') &&
      card.includes(`\n- in alertdialog "${SUPPRIMER}"\n`),
    card,
  );

  // A second click on the pointed element within GESTURE_MS (src/pointing.ts) is the rest of the pointing gesture.
  await Bun.sleep(700);
  await app.getByRole("button", { name: "Confirmer" }).click();
  await app.getByRole("option", { name: "Lausanne" }).click();
  await app.getByRole("button", { name: "Actions" }).click();
  await app.getByRole("menuitem", { name: "Archiver" }).click();
  await app.getByRole("button", { name: "Nouveau dossier" }).click();
  await app.getByLabel("Demandeur").fill("Martin");
  await app.getByLabel("Urgent").check();
  await app.locator("#mat-select-0").click();
  await app.getByRole("option", { name: "Vaud" }).click();
  await app.getByLabel("Pièce d'identité").check();
  await app.getByRole("button", { name: "Créer" }).click();
  await app.getByText("Dossier créé").waitFor();
  await app.locator("#mat-select-1").click();
  await app.getByRole("option", { name: "En attente" }).click();
  const recorded = await settled();

  const steps = recorded?.steps ?? [];
  check(
    "every action is one step",
    steps.length === EXPECTED.length,
    steps.map(({ kind, target }) => `${kind} ${target?.description.name ?? ""}`).join("\n"),
  );
  for (const [index, [what, expected]] of EXPECTED.entries()) {
    const actual = steps[index]?.target?.context ?? [];
    check(
      `${what}: its context`,
      JSON.stringify(actual) === JSON.stringify(expected),
      JSON.stringify(actual),
    );
  }
  const stored = JSON.stringify(recorded);
  check(
    "masked values stay out of the recording, contexts included",
    !stored.includes("confidentiel") && !stored.includes("Martin"),
  );

  await popup.open();
  await popup.waitText("#summary", (text) => text.includes("étape"));
  const details = String(
    await popup.run(
      `[...document.querySelectorAll('#steps .detail')].map((line) => line.textContent).join('\\n')`,
    ),
  );
  const heights = z
    .array(z.number())
    .parse(
      await popup.run(
        `[...document.querySelectorAll('#steps .detail')].map((line) => line.getBoundingClientRect().height)`,
      ),
    );
  check(
    "the popup's detail lines name the list item, the group or the dialog",
    details.includes("option · Canton 2/3\n") &&
      details.includes("button · Supprimer la pièce jointe ?\n") &&
      details.includes("radio · coché · Type de dossier\n") &&
      details.includes("menuitem · Actions 2/2\n") &&
      details.includes("textbox · « •••• » · Pièces jointes 2/3\n") &&
      details.includes("option · Communes 42/312\n"),
    details,
  );
  check(
    "each detail line stays one line, as high as the shortest",
    heights.length === EXPECTED.length && Math.max(...heights) === Math.min(...heights),
    `${JSON.stringify(heights)}\n${details}`,
  );
  if (shotsFolder !== null) {
    await mkdir(shotsFolder, { recursive: true });
    await popup.screenshot(join(shotsFolder, "context-steps.png"));
  }

  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  await popup.click("#export");
  await popup.waitText("#notice", (text) => text.startsWith("Exporté"));
  const files = await downloadsDone(EXPECTED.length + 2);
  check(
    "the export lands in the test profile",
    files.every(({ filename }) => filename.startsWith(`${downloads}/stepcapture/`)),
    files[0]?.filename,
  );
  const markdownFile = files.find(({ filename }) => filename.endsWith("steps.md"))?.filename ?? "";
  const jsonFile = files.find(({ filename }) => filename.endsWith("steps.json"))?.filename ?? "";
  const markdown = await readFile(markdownFile, "utf8");
  const json = await readFile(jsonFile, "utf8");
  if (shotsFolder !== null) {
    await writeFile(join(shotsFolder, "context-steps.md"), markdown);
    await writeFile(join(shotsFolder, "context-steps.json"), json);
    await writeFile(join(shotsFolder, "context-card.md"), card);
  }
  const lines = [
    '- in list "Pièces jointes", item 2 of 3\n  - item: contrat.pdf •••• Supprimer\n',
    `- in alertdialog "${SUPPRIMER}"\n- xpath candidates`,
    '- in listbox "Communes", item 42 of 312\n',
    '- in menu opened from button "Actions", item 2 of 2\n',
    '- in dialog "Nouveau dossier"\n- in radiogroup "Type de dossier"\n',
    '- in dialog "Nouveau dossier"\n- in listbox "Canton" opened from combobox "Canton", item 2 of 3\n',
    '- in dialog "Nouveau dossier"\n- in group "Pièces à joindre"\n',
    '- in listbox "Statut" opened from combobox "Statut", item 2 of 3\n',
    '- in tablist "Dossier", item 2 of 3\n',
  ];
  const missing = lines.filter((line) => !markdown.includes(line));
  check(
    "steps.md on disk writes each structure on its own line, outermost first",
    missing.length === 0,
    `missing:\n${missing.join("\n")}\n---\n${markdown}`,
  );
  check(
    "steps.json on disk keeps each context, and no masked value",
    json.includes('"role": "alertdialog"') &&
      json.includes('"owner": {\n') &&
      !json.includes("confidentiel") &&
      !json.includes("Martin"),
  );

  const child = Bun.spawn(
    ["bun", join(import.meta.dir, "../scripts/replay.ts"), jsonFile, "--base-url", origin],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const output = `${stdout}${stderr}`;
  console.log(output);
  const summary = output.trimEnd().split("\n").at(-1)?.split(" · ") ?? [];
  check(
    "the export replays: every step is found again",
    exitCode === 0 &&
      summary.includes(`${String(EXPECTED.length)} of ${String(EXPECTED.length)} steps replayed`) &&
      summary.includes("0 lost steps"),
    output,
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
