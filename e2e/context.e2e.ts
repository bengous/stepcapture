// The structures around a recorded element, in Playwright's Chromium with the unpacked extension, on a page built as
// Angular Material renders it (e2e/material-app.ts): tabs, a list of attachments with a confirmation dialog, a
// virtualised listbox, a menu and a select whose panels sit in the overlay at the end of `body`, a dialog holding a
// form, a radio group, a fieldset and a select, a table with a select in each row. Values are masked. Each step's
// `context` in storage, its first locator, the popup's lines, a copied element card, steps.md and steps.json in the
// export zip on disk, and a replay of that zip with scripts/replay.ts. Then a second recording in an open shadow root, checked in storage.
// Usage: bun e2e/context.e2e.ts (after bun run build); STEPCAPTURE_SHOTS=<folder> writes there the popup's step list,
// the copied card, and the export's steps.md and steps.json.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { SessionSchema } from "../src/export/session.ts";
import type { Session } from "../src/export/session.ts";
import { exportMismatch, launch, popupDriver, readExport, startApp } from "./kit.ts";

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
    if (items.length >= atLeast && items.every(({ state }) => state !== "in_progress")) {
      return items;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export download did not end.");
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
const PERSON = {
  kind: "table",
  caption: "",
  column: { index: 2, header: "Rôle" },
  row: {
    index: 2,
    of: 2,
    cells: [
      { header: "Nom", text: "Marc Rochat" },
      { header: "Rôle", text: "••••" },
    ],
  },
};
const SETTINGS_DIALOG = { kind: "dialog", role: "dialog", name: "Réglages", heading: "" };
const SHADOW_EXPECTED: readonly (readonly [string, readonly unknown[]])[] = [
  ["navigate", []],
  [
    "click a button of a list item in a shadow root, the dialog around its host included",
    [
      SETTINGS_DIALOG,
      {
        kind: "list",
        role: "list",
        name: "Favoris",
        owner: null,
        item: { index: 2, of: 2, text: "Budget Ouvrir" },
      },
    ],
  ],
  ["click a popup trigger in a shadow root", [SETTINGS_DIALOG]],
  [
    "click an option whose trigger is found in the same shadow root",
    [
      SETTINGS_DIALOG,
      {
        kind: "list",
        role: "listbox",
        name: "",
        owner: { role: "button", name: "Langue" },
        item: { index: 2, of: 2, text: "" },
      },
    ],
  ],
  ["click an icon drawn in SVG, outside any structure", []],
  ["click a chart's bar", []],
  ["click a chip's ×", []],
  ["click a star of a small rating", []],
  ["click an icon alone in a wide block", []],
  ["click a stroke of an icon whose strokes meet", []],
];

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
  ["click the select of a table row", [PERSON]],
  [
    "click an option of its overlay panel, placed in the row of its select",
    [
      PERSON,
      {
        kind: "list",
        role: "listbox",
        name: "Rôle",
        owner: { role: "combobox", name: "Rôle" },
        item: { index: 2, of: 3, text: "" },
      },
    ],
  ],
  ["click a select that opens on the press, behind a backdrop, as MUI's", []],
  [
    "click an option of its panel",
    [
      {
        kind: "list",
        role: "listbox",
        name: "Priorité",
        owner: { role: "combobox", name: "Priorité" },
        item: { index: 2, of: 3, text: "" },
      },
    ],
  ],
];
// The options chosen below, masked as a native select's chosen option is, wherever the page shows them again.
const CHOSEN = ["Lausanne", "Valais", "En attente", "Lecteur", "Haute"];

function checkContexts(
  steps: Session["steps"],
  expected: readonly (readonly [string, readonly unknown[]])[],
): void {
  check(
    "every action is one step",
    steps.length === expected.length,
    steps.map(({ kind, target }) => `${kind} ${target?.description.name ?? ""}`).join("\n"),
  );
  for (const [index, [what, wanted]] of expected.entries()) {
    const actual = steps[index]?.target?.context ?? [];
    check(
      `${what}: its context`,
      JSON.stringify(actual) === JSON.stringify(wanted),
      JSON.stringify(actual),
    );
  }
}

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

  // A second click on the pointed element within GESTURE_MS (src/recorder/pointing.ts) is the rest of the pointing gesture.
  await Bun.sleep(700);
  await app.getByRole("button", { name: "Confirmer" }).click();
  await app.getByRole("option", { name: "Lausanne" }).click();
  await app.getByRole("button", { name: "Actions" }).click();
  await app.getByRole("menuitem", { name: "Archiver" }).click();
  await app.getByRole("button", { name: "Nouveau dossier" }).click();
  await app.getByLabel("Demandeur").fill("Martin");
  await app.getByLabel("Urgent").check();
  await app.locator("#mat-select-0").click();
  await app.getByRole("option", { name: "Valais" }).click();
  await app.getByLabel("Pièce d'identité").check();
  await app.getByRole("button", { name: "Créer" }).click();
  await app.getByText("Dossier créé").waitFor();
  await app.locator("#mat-select-1").click();
  await app.getByRole("option", { name: "En attente" }).click();
  await app.locator("#mat-select-3").click();
  await app.getByRole("option", { name: "Lecteur" }).click();
  await app.locator("#prio").click();
  await app.getByRole("option", { name: "Haute" }).click();
  await app.getByRole("combobox", { name: "Priorité" }).getByText("Haute").waitFor();
  const recorded = await settled();

  const steps = recorded?.steps ?? [];
  checkContexts(steps, EXPECTED);
  // Playwright clicks a select in its middle, on the placeholder `span` inside the trigger, as a tester does.
  const triggers = [11, 15].map((index) => steps[index]?.target);
  check(
    "a click on a select's inner part is the select's: role combobox, its label, a unique locator",
    triggers.every(
      (target, index) =>
        target?.description.role === "combobox" &&
        target.description.name === ["Canton", "Statut"][index] &&
        target.xpaths[0]?.basis === "label" &&
        target.xpaths[0].matches === 1,
    ),
    JSON.stringify(triggers.map((target) => [target?.description, target?.xpaths[0]])),
  );
  const remove = steps[3]?.target?.xpaths[0];
  check(
    "a Supprimer among three is found by its list item's text",
    remove?.xpath ===
      "//li[contains(normalize-space(), 'contrat.pdf')]//button[normalize-space()='Supprimer']" &&
      remove.matches === 1,
    JSON.stringify(steps[3]?.target?.xpaths),
  );
  const personRole = steps[17]?.target?.xpaths[0];
  check(
    "a select among one per row is found by its row's text",
    personRole?.xpath ===
      "//*[@role='row'][contains(normalize-space(), 'Marc Rochat')]//mat-select[@aria-label='Rôle']" &&
      personRole.matches === 1,
    JSON.stringify(steps[17]?.target?.xpaths),
  );
  const stored = JSON.stringify(recorded);
  check(
    "masked values stay out of the recording, contexts included",
    !stored.includes("confidentiel") && !stored.includes("Martin"),
  );
  const press = steps[19]?.target?.description;
  check(
    "a click whose press opened a backdrop under the pointer is the pressed select's, not body's",
    press?.role === "combobox" && press.name === "Priorité",
    JSON.stringify(press),
  );
  const choices = [5, 12, 16, 18, 20].map((index) => steps[index]?.target);
  check(
    "a chosen option of a select built from other elements is named and shown masked, its data-value too",
    choices.every(
      (target) =>
        target?.description.role === "option" &&
        target.description.name === "••••" &&
        target.state.text === "••••",
    ) && steps[20]?.target?.description.openingTag.includes('data-value="••••"') === true,
    JSON.stringify(choices.map((target) => [target?.description, target?.state.text])),
  );
  const chosenShown = CHOSEN.filter((name) => stored.toLowerCase().includes(name.toLowerCase()));
  check(
    "no chosen option shows in the recording: its step, the select that shows it, the options around it",
    chosenShown.length === 0,
    chosenShown.join(", "),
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
      details.includes("option · Communes 42/312\n") &&
      details.includes("combobox · ligne 2, colonne Rôle\n") &&
      details.includes("option · ligne 2, colonne Rôle\n") &&
      details.endsWith("option · Priorité 2/3"),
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
  await popup.waitText("#exported", (text) => text.startsWith("Exporté"));
  const files = await downloadsDone(1);
  const zipPath = files[0]?.filename ?? "";
  check(
    "the export lands in the test profile, one zip",
    files.length === 1 &&
      files[0]?.state === "complete" &&
      zipPath.startsWith(`${downloads}/stepcapture/`),
    JSON.stringify(files),
  );
  const zip = await readExport(zipPath);
  check("the zip holds the images steps.md cites", exportMismatch(zip) === "", exportMismatch(zip));
  const { markdown, json } = zip;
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
    '- in table, row 2 of 2, column "Rôle"\n  - Nom: Marc Rochat · Rôle: ••••\n- in listbox "Rôle" opened from combobox "Rôle", item 2 of 3\n',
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
    ["bun", join(import.meta.dir, "../scripts/replay.ts"), zipPath, "--base-url", origin],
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
    "the export replays: every step is found again, each by its first locator",
    exitCode === 0 &&
      summary.includes(`${String(EXPECTED.length)} of ${String(EXPECTED.length)} steps replayed`) &&
      summary.includes("0 fragile locators") &&
      summary.includes("0 lost steps"),
    output,
  );

  // An XPath does not enter a shadow root: this recording is checked in storage, not replayed.
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await app.goto(`${origin}/shadow`);
  await app.bringToFront();
  await popup.open();
  await popup.start("Réglages");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();
  await app.getByRole("listitem").nth(1).getByRole("button", { name: "Ouvrir" }).click();
  await app.getByRole("button", { name: "Langue" }).click();
  await app.getByRole("option", { name: "Deutsch" }).click();
  // The icon's path is what the pointer hits, as on demoqa's web tables.
  await app.locator("#edit-record-2 path").click();
  // A chart's bar and a chip's ×: parts of a drawing whose container holds more than the part clicked.
  await app.locator("#chart rect").nth(1).click();
  await app.locator(".chip path").click();
  // A star of a rating drawn as one small SVG, an icon at the start of a block much wider than it, a bin's lid.
  await app.locator("#rating path").nth(3).click();
  await app.locator("#wide path").click();
  // The lid is a line, whose box has no height: the click is aimed at its stroke, which the pointer then hits.
  await app.evaluate(() => {
    document.querySelector("#bin")?.addEventListener("click", (event) => {
      document.body.dataset["binHit"] = String(
        event.target === document.querySelector("#bin path"),
      );
    });
  });
  await app.locator("#bin svg").click({ position: { x: 12, y: 6 } });
  const shadowSteps = (await settled())?.steps ?? [];
  checkContexts(shadowSteps, SHADOW_EXPECTED);
  const headings = shadowSteps.slice(1, 4).map((step) => step.target?.description.heading);
  check(
    "a step in a shadow root is under the heading before its host, not the page's last one",
    headings.every((heading) => heading === "Préférences"),
    JSON.stringify(headings),
  );
  const icon = shadowSteps[4]?.target;
  check(
    "a click on an icon's SVG path is the click on the element around the icon",
    icon?.description.tag === "span" &&
      icon.description.heading === "Historique" &&
      icon.xpaths[0]?.xpath === "//span[@id='edit-record-2']",
    JSON.stringify(icon?.description) + JSON.stringify(icon?.xpaths[0]),
  );
  // Each part's first XPath, evaluated on the page, must find the part clicked, not the box around the drawing.
  const found = await app.evaluate(
    (xpaths) =>
      xpaths.map((xpath) => {
        const hit = document.evaluate(
          xpath,
          document,
          null,
          XPathResult.FIRST_ORDERED_NODE_TYPE,
          null,
        ).singleNodeValue;
        return hit === document.querySelectorAll("#chart rect")[1]
          ? "bar 2"
          : hit === document.querySelector(".chip path")
            ? "chip ×"
            : String(hit?.nodeName);
      }),
    shadowSteps.slice(5, 7).map((step) => step.target?.xpaths[0]?.xpath ?? ""),
  );
  check(
    "a click on a chart's bar, or on a chip's × beside its label, stays on the part clicked",
    shadowSteps[5]?.target?.description.tag === "rect" &&
      shadowSteps[6]?.target?.description.tag === "path" &&
      found.join(",") === "bar 2,chip ×",
    `${JSON.stringify(shadowSteps.slice(5, 7).map((step) => step.target?.description.tag))} ${found.join(",")}`,
  );
  // A replay clicks the centre of what the first XPath finds: the rating's centre is its third star, the block's centre
  // is blank. Each must find the part clicked.
  const reached = await app.evaluate(
    (xpaths) =>
      xpaths.map((xpath) => {
        const hit = document.evaluate(
          xpath,
          document,
          null,
          XPathResult.FIRST_ORDERED_NODE_TYPE,
          null,
        ).singleNodeValue;
        return hit === document.querySelectorAll("#rating path")[3]
          ? "star 4"
          : hit === document.querySelector("#wide path")
            ? "wide icon"
            : String(hit?.nodeName);
      }),
    shadowSteps.slice(7, 9).map((step) => step.target?.xpaths[0]?.xpath ?? ""),
  );
  check(
    "a click on a star of a small rating, or on an icon alone in a wide block, stays on the part clicked",
    reached.join(",") === "star 4,wide icon",
    `${JSON.stringify(shadowSteps.slice(7, 9).map((step) => step.target?.xpaths[0]))} ${reached.join(",")}`,
  );
  const bin = shadowSteps[9]?.target;
  check(
    "a click on a stroke of an icon whose strokes meet is the click on the element around the icon",
    (await app.evaluate(() => document.body.dataset["binHit"])) === "true" &&
      bin?.description.tag === "span" &&
      bin.xpaths[0]?.xpath === "//span[@id='bin']",
    JSON.stringify(bin?.description) + JSON.stringify(bin?.xpaths[0]),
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
