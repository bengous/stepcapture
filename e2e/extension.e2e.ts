// The whole flow in Playwright's Chromium with the unpacked extension, driven through the toolbar popup as a tester
// would: start, act on a local application (typed fields, Enter, select, checkbox, password, a frame, a submit),
// point at expected results (kept, cancelled with Esc, dismissed), stop, review, delete a step, resume, export to
// disk, replay the export with scripts/replay.ts, and clear. Usage: bun run test:e2e
import { readdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";

import { SessionSchema } from "../src/export/session.ts";
import type { Session, Step } from "../src/export/session.ts";
import {
  answerExpected,
  exportMismatch,
  openReport,
  launch,
  popupDriver,
  readExport,
  startApp,
  unzipProblem,
  VALIDATION_FRAME,
} from "./kit.ts";
import { inkIn } from "./pixels.ts";

const EditableTarget = z
  .object({
    xpaths: z.array(z.object({ xpath: z.string(), basis: z.string(), matches: z.number() })),
    state: z.object({ text: z.string() }).loose(),
  })
  .loose();
const EditableStepSchema = z
  .object({
    kind: z.string(),
    url: z.string(),
    frameUrl: z.string().nullable(),
    target: EditableTarget.nullable(),
  })
  .loose();
type EditableStep = z.infer<typeof EditableStepSchema>;
/** An exported steps.json as far as the replay checks change it; every other field is kept as is. */
const EditableExport = z.object({ steps: z.array(EditableStepSchema) }).loose();
const ExportedJson = z.object({ steps: z.array(z.object({ shot: z.string().nullable() })) });
/** What an export popup line ends on: the file written, or why there is none. */
const exportEnded = (text: string): boolean =>
  text.startsWith("Exporté") ||
  text.startsWith("Export annulé") ||
  text.startsWith("L'export a échoué");

/** When the user's real Downloads folder last gained or lost an entry; `null` on a machine without one. */
const realDownloadsChangedAt = (): Promise<number | null> =>
  stat(join(homedir(), "Downloads")).then(
    ({ mtimeMs }) => mtimeMs,
    () => null,
  );

const realDownloadsBefore = await realDownloadsChangedAt();
const { server, origin } = startApp();
const { context, worker, port, profile, downloads } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const workerErrors: string[] = [];
worker.on("console", (message) => {
  if (message.type() === "error") {
    workerErrors.push(message.text());
  }
});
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

const kindsOf = (recorded: Session | null): string =>
  (recorded?.steps ?? []).map(({ kind }) => kind).join(" ");

const nthStep = (recorded: Session | null, kind: Step["kind"], nth = 0): Step | undefined =>
  (recorded?.steps ?? []).filter((step) => step.kind === kind)[nth];

/** The stored screenshot of a step, as a data URL. */
function shotOf(step: Step | undefined): Promise<string | null> {
  const key = step?.shot ?? null;
  if (key === null) {
    return Promise.resolve(null);
  }
  return worker.evaluate(async (shot) => {
    const { [shot]: stored } = await chrome.storage.local.get(shot);
    return String(stored);
  }, key);
}

/** The summary line of a replay, cut into its segments: an exact segment never matches "11 lost steps" for "1". */
function summaryHas(output: string, segment: string): boolean {
  const summary = output.trimEnd().split("\n").at(-1) ?? "";
  return summary.split(" · ").includes(segment);
}

/** The replay line of step `index` (0-based) with its mark, or "" when that step has another mark. */
function lineOf(output: string, mark: string, index: number): string {
  return output.split("\n").find((line) => line.startsWith(`${mark} ${String(index + 1)} `)) ?? "";
}

const ExportedHighlights = z.object({
  steps: z.array(z.object({ highlight: z.object({ seen: z.string() }).nullable() })),
});

async function replayExport(
  file: string,
  base: string,
): Promise<{ exitCode: number; output: string }> {
  const child = Bun.spawn(
    ["bun", join(import.meta.dir, "../scripts/replay.ts"), file, "--base-url", base],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, output: `${stdout}${stderr}` };
}

async function pickExpectation(): Promise<void> {
  await popup.open();
  await popup.click("#pick");
  await Bun.sleep(300);
}

/** Every download of the profile, once none is in progress, oldest first. */
async function downloadsDone(atLeast = 1) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const items = await worker.evaluate(async () =>
      (await chrome.downloads.search({ orderBy: ["startTime"] })).map(({ filename, state }) => ({
        filename,
        state,
      })),
    );
    if (items.length >= atLeast && items.every(({ state }) => state !== "in_progress")) {
      return items;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export downloads did not end.");
}

try {
  const app = await context.newPage();
  await app.goto(`${origin}/form`);
  await app.bringToFront();

  await popup.open();
  check(
    "the popup opens on the start form",
    (await popup.visible("#start-form")) && !(await popup.visible("#session")),
  );
  await popup.start("Créer un employé");
  const started = await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  const heading = await popup.text("#title");
  check(
    "starting from the popup records the active tab, under the scenario's name",
    heading === "Créer un employé",
    `${heading} · ${started}`,
  );
  await settled();

  const search = app.getByLabel("Recherche");
  const searchBox = await search.boundingBox();
  await app.getByLabel("Nom").evaluate((field) => {
    field.setAttribute("data-dashlane-rid", "c4daead366cafff5");
  });
  await search.pressSequentially("Dupont", { delay: 80 });
  await search.press("Enter");
  await app.waitForURL(`${origin}/form?q=Dupont`);
  await settled();
  await app.getByLabel("Nom").fill("Dupont");
  await app.getByLabel("Canton").selectOption("Valais");
  await app.getByLabel("Actif").check();
  await app.getByLabel("Mot de passe").fill("secret-value");
  await app
    .frameLocator(VALIDATION_FRAME)
    .getByRole("button", { name: "Confirmer la validation" })
    .click();
  await app.locator('form[action="/done"] button[type=submit]').click();
  await app.waitForURL(`${origin}/done`);
  await settled();
  await app.locator(".badge").click();
  await settled();
  await app.locator(".archived").click();
  await settled();

  await pickExpectation();
  await app.locator(".toast").click();
  await answerExpected(app, "Un message confirme la création");
  await settled();

  await pickExpectation();
  await app.keyboard.press("Escape");
  await app.getByRole("link", { name: "Retour au formulaire" }).click();
  await app.waitForURL(`${origin}/form`);
  await settled();

  await pickExpectation();
  await app.locator("h6").first().click();
  await answerExpected(app, null);
  const recorded = await settled();

  const expected =
    "navigate fill submit navigate fill select check fill click click navigate click click expect click navigate";
  check(
    "every interaction is one step, in the order of the actions",
    kindsOf(recorded) === expected,
    kindsOf(recorded),
  );
  check(
    "Enter in a field records its value, then the submit",
    nthStep(recorded, "fill")?.target?.state.value === "Dupont" &&
      nthStep(recorded, "submit")?.target?.description.tag === "form",
  );
  const typedInk = await inkIn(app, await shotOf(nthStep(recorded, "fill")), searchBox);
  const afterInk = await inkIn(app, await shotOf(nthStep(recorded, "navigate", 1)), searchBox);
  check(
    "the screenshot of a field left with Enter shows what was typed, not the page after it",
    typedInk > 0 && afterInk === 0,
    `${String(typedInk)} dark pixels in the field when typed, ${String(afterInk)} once the page has changed`,
  );
  const nameTarget = nthStep(recorded, "fill", 1)?.target;
  check(
    "an attribute another extension wrote on a field stays out of the step",
    nameTarget !== null &&
      nameTarget !== undefined &&
      !`${nameTarget.description.openingTag}${nameTarget.block.html}`.includes("dashlane"),
    nameTarget?.description.openingTag,
  );
  check(
    "a typed field keeps its value",
    nthStep(recorded, "fill", 1)?.target?.state.value === "Dupont",
  );
  check("a password is masked", nthStep(recorded, "fill", 2)?.target?.state.value === "••••");
  check(
    "a select keeps its chosen text",
    nthStep(recorded, "select")?.target?.state.value === "Valais",
  );
  check("a checkbox keeps its state", nthStep(recorded, "check")?.target?.state.checked === true);
  const inFrame = nthStep(recorded, "click");
  check(
    "a click inside a frame says which frame",
    inFrame?.frameUrl === `${origin}/frame` &&
      inFrame.target?.description.name === "Confirmer la validation",
    JSON.stringify(inFrame?.frameUrl),
  );

  const nameXPaths = nthStep(recorded, "fill", 1)?.target?.xpaths ?? [];
  check(
    "a generated id is no candidate",
    nameXPaths.every(({ xpath }) => !xpath.includes("@id='mat-input-3'")),
    JSON.stringify(nameXPaths),
  );
  check(
    "the label-anchored XPath of the field is unique",
    nameXPaths.some(
      ({ xpath, matches }) =>
        xpath === "//input[@id=//label[normalize-space()='Nom']/@for]" && matches === 1,
    ),
    JSON.stringify(nameXPaths),
  );
  const save = nthStep(recorded, "click", 1)?.target?.xpaths ?? [];
  check(
    "the save button, ambiguous by its text, is found through its section",
    save.length > 0 && save.every(({ matches, basis }) => matches === 1 && basis === "scoped"),
    JSON.stringify(save),
  );

  const expectation = nthStep(recorded, "expect");
  check(
    "the expectation keeps the tester words and the element text",
    expectation?.note === "Un message confirme la création" &&
      expectation.target?.state.text === "Employé créé avec succès",
  );
  check(
    "the checked message is found by its text",
    expectation?.target?.xpaths[0]?.xpath ===
      "//*[@role='status'][normalize-space()='Employé créé avec succès']",
  );
  check(
    "Esc and a dismissed prompt leave no expectation, and the pick never reached the page",
    (recorded?.steps ?? []).filter(({ kind }) => kind === "expect").length === 1 &&
      nthStep(recorded, "click", 4)?.target?.description.name === "Retour au formulaire",
  );
  const tableContext = nthStep(recorded, "click", 2)?.target?.context;
  check(
    "a click in a table cell keeps its caption, column header and row values, not hidden text, not the footer",
    JSON.stringify(tableContext) ===
      JSON.stringify([
        {
          kind: "table",
          caption: "Dossiers en cours",
          column: { index: 3, header: "Statut" },
          row: {
            index: 2,
            of: 3,
            cells: [
              { header: "N°", text: "2024-118" },
              { header: "Demandeur", text: "Martin" },
              { header: "Statut", text: "En attente" },
              { header: "Actions", text: "Voir" },
              { header: "Actions", text: "Archiver" },
            ],
          },
        },
      ]),
    JSON.stringify(tableContext),
  );
  const gridContext = nthStep(recorded, "click", 3)?.target?.context;
  check(
    "a click in a virtualised ARIA grid keeps its true row, column and header",
    JSON.stringify(gridContext) ===
      JSON.stringify([
        {
          kind: "table",
          caption: "Archives",
          column: { index: 4, header: "Statut" },
          row: {
            index: 56,
            of: 200,
            cells: [
              { header: "N°", text: "2023-056" },
              { header: "Statut", text: "Archivé" },
            ],
          },
        },
      ]),
    JSON.stringify(gridContext),
  );
  const saveContext = nthStep(recorded, "click", 1)?.target?.context;
  check(
    "a click in a form without a name keeps the heading just before the form",
    JSON.stringify(saveContext) ===
      JSON.stringify([{ kind: "form", name: "", heading: "Informations personnelles" }]),
    JSON.stringify(saveContext),
  );
  check(
    "a click in no structure has no context",
    nthStep(recorded, "click", 0)?.target?.context.length === 0,
    JSON.stringify(nthStep(recorded, "click", 0)?.target?.context),
  );
  check(
    "every step has a screenshot",
    (recorded?.steps ?? []).every(({ shot }) => shot !== null),
    (recorded?.steps ?? []).map(({ shotError }) => shotError ?? "ok").join(", "),
  );

  await popup.open();
  await popup.waitText("#summary", (text) => text.includes("étape"));
  const listed = Number(await popup.run(`document.querySelectorAll('#steps li').length`));
  check(
    "the popup lists every step",
    listed === recorded?.steps.length,
    `${String(listed)} listed`,
  );
  const details = String(
    await popup.run(
      `[...document.querySelectorAll('#steps .detail')].map((line) => line.textContent).join('\\n')`,
    ),
  );
  check(
    "the popup's detail lines give a table click its row and column, and a password masked",
    details.includes("ligne 2, colonne Statut") && details.includes("« •••• »"),
    details,
  );
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  check(
    "stopping offers resume and export, not pointing",
    (await popup.visible("#resume")) &&
      (await popup.visible("#export")) &&
      !(await popup.visible("#pick")),
  );
  await popup.run(`document.querySelector('#steps li:last-child button').click(), 1`);
  const total = (recorded?.steps.length ?? 0) - 1;
  await popup.waitText("#summary", (text) => text.includes(`${String(total)} étapes`));
  check(
    "a step deleted in the popup is gone",
    kindsOf(await session()) === expected.replace(/ navigate$/u, ""),
    kindsOf(await session()),
  );

  await app.getByLabel("Canton").selectOption("Genève");
  check("nothing is recorded while stopped", (await settled())?.steps.length === total);
  await popup.click("#resume");
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  await app.getByLabel("Canton").selectOption("Fribourg");
  const resumed = await settled();
  check(
    "resuming records again",
    resumed?.steps.length === total + 1 && resumed.steps.at(-1)?.target?.state.value === "Fribourg",
    kindsOf(resumed),
  );
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));

  await popup.click("#export");
  const exported = await popup.waitText("#exported", exportEnded);
  const files = await downloadsDone();
  const zipPath = files[0]?.filename ?? "";
  check(
    "the export makes exactly one download, a zip that completes",
    files.length === 1 && files[0]?.state === "complete" && zipPath.endsWith(".zip"),
    JSON.stringify(files),
  );
  check(
    "the popup says the export is written, with the path the browser wrote it to",
    exported === `Exporté : ${zipPath}`,
    exported,
  );
  const exportedAt = String(
    await popup.run(
      `(() => { const box = document.querySelector("#exported").getBoundingClientRect(); return JSON.stringify({ bottom: Math.round(box.bottom), height: innerHeight, steps: document.querySelectorAll("#steps li").length }); })()`,
    ),
  );
  check(
    "the popup shows its export line without a scroll, below many steps",
    JSON.parse(exportedAt).bottom <= JSON.parse(exportedAt).height,
    exportedAt,
  );
  check(
    "the export lands in the test profile, never in the user Downloads",
    zipPath.startsWith(`${downloads}/stepcapture/`),
    zipPath,
  );
  check(
    "no file passes through the user Downloads, even a temporary one",
    (await realDownloadsChangedAt()) === realDownloadsBefore,
    "The user's Downloads folder changed during the run: Chromium staged a download there, or a download of theirs landed meanwhile.",
  );
  const zip = await readExport(zipPath);
  const shots = [...zip.entries.keys()].filter(
    (name) => name.endsWith(".png") && !name.endsWith("-framed.png"),
  );
  const framed = [...zip.entries.keys()].filter((name) => name.endsWith("-framed.png"));
  // The steps exported whose element was on the screenshot as it was taken: a step acted on just before the page
  // changed is not.
  const onShot = ExportedHighlights.parse(JSON.parse(zip.json)).steps.filter(({ highlight }) =>
    ["visible", "covered"].includes(highlight?.seen ?? ""),
  ).length;
  check(
    "the zip holds steps.html, steps.md, steps.json and one image per step at its root, and a framed copy of each step whose element shows",
    zip.entries.size === total + 4 + framed.length &&
      shots.length === total + 1 &&
      onShot > 0 &&
      framed.length === onShot,
    `${String(onShot)} on their screenshot\n${[...zip.entries.keys()].join("\n")}`,
  );
  check(
    "the zip's images are exactly those steps.md cites and steps.json names",
    exportMismatch(zip) === "",
    exportMismatch(zip),
  );
  const report = await openReport(context, zip, false);
  check(
    "steps.html, opened alone from the disk, shows every step and its screenshot, runs its own script only, and asks nothing of the network",
    report.steps === total + 1 &&
      report.editable &&
      report.images === total + 1 &&
      report.loaded === report.images &&
      report.elsewhere.length === 0 &&
      report.console.length === 0 &&
      report.text.includes("Créer un employé") &&
      report.text.includes("Un message confirme la création"),
    JSON.stringify({ ...report, text: report.text.slice(0, 300) }),
  );
  check(
    "the zip passes unzip's integrity test",
    unzipProblem(zipPath) === "",
    unzipProblem(zipPath),
  );
  const { markdown } = zip;
  const jsonText = zip.json;
  const json = ExportedJson.parse(JSON.parse(jsonText));
  check(
    "steps.md on disk reads as a scenario",
    markdown.startsWith("# Scenario: Créer un employé") &&
      markdown.includes("- expected (tester): Un message confirme la création") &&
      markdown.includes(`## Step ${String(total + 1)}: select`),
  );
  check(
    "steps.md places the table click in its row, each value under its column",
    markdown.includes(
      '- in table "Dossiers en cours", row 2 of 3, column "Statut"\n  - N°: 2024-118 · Demandeur: Martin · Statut: En attente · Actions: Voir · Actions: Archiver\n',
    ),
  );
  check(
    "steps.json keeps the table context",
    jsonText.includes('"header": "Statut"') && jsonText.includes('"text": "2024-118"'),
  );
  check(
    "steps.json on disk names the images",
    json.steps.length === total + 1 && json.steps[0]?.shot === "step-01.png",
  );
  const replay = await replayExport(zipPath, origin);
  check(
    "the export zip replays: every step is found again by its first xpath",
    replay.exitCode === 0 &&
      summaryHas(replay.output, `${String(total + 1)} of ${String(total + 1)} steps replayed`) &&
      summaryHas(replay.output, "0 fragile locators") &&
      summaryHas(replay.output, "0 lost steps"),
    replay.output,
  );
  const exportText = jsonText;
  const replayVariant = async (
    name: string,
    edit: (steps: EditableStep[]) => void,
    base = origin,
  ): Promise<{ exitCode: number; output: string }> => {
    const copy = EditableExport.parse(JSON.parse(exportText));
    edit(copy.steps);
    const file = join(profile, `${name}.json`);
    await writeFile(file, JSON.stringify(copy));
    return replayExport(file, base);
  };
  const gone = { xpath: "//button[@id='gone']", basis: "id", matches: 1 };
  const indexOf = (steps: readonly EditableStep[], kind: string, nth = 0): number =>
    steps.flatMap((step, index) => (step.kind === kind ? [index] : []))[nth] ?? -1;
  const exportSteps = EditableExport.parse(JSON.parse(exportText)).steps;

  const lostIndex = indexOf(exportSteps, "click");
  const lost = await replayVariant("lost", (steps) => {
    const target = steps[lostIndex]?.target;
    if (target) {
      target.xpaths = [gone];
    }
  });
  check(
    "a target no xpath finds is reported as a lost step, and the replay exits non-zero",
    lost.exitCode === 1 &&
      lineOf(lost.output, "✗", lostIndex).includes("no xpath finds the element") &&
      summaryHas(lost.output, "1 lost step"),
    lost.output,
  );

  const fragileIndex = indexOf(exportSteps, "fill", 1);
  const fragile = await replayVariant("fragile", (steps) => {
    steps[fragileIndex]?.target?.xpaths.unshift(gone);
  });
  check(
    "a target only a later xpath finds is a fragile locator, and the replay still passes",
    fragile.exitCode === 0 &&
      lineOf(fragile.output, "!", fragileIndex).includes("xpath 1 (id) not found, xpath 2 (") &&
      summaryHas(fragile.output, "1 fragile locator") &&
      summaryHas(fragile.output, "0 lost steps"),
    fragile.output,
  );

  const expectIndex = indexOf(exportSteps, "expect");
  const differs = await replayVariant("differs", (steps) => {
    const target = steps[expectIndex]?.target;
    if (target) {
      target.state = { ...target.state, text: "Employé supprimé", disabled: true };
    }
  });
  check(
    "an expectation whose text or disabled state differs is a failed step, and the replay exits non-zero",
    differs.exitCode === 1 &&
      lineOf(differs.output, "✗", expectIndex).includes(
        'state differs: text "Employé créé avec succès", recorded "Employé supprimé"; disabled false, recorded true',
      ) &&
      summaryHas(differs.output, "1 failed step"),
    differs.output,
  );

  const unreachable = "http://127.0.0.1:1/elsewhere";
  const elsewhere = await replayVariant(
    "elsewhere",
    (steps) => {
      for (const step of steps) {
        step.url = step.url.replace(origin, "http://recorded.test");
        step.frameUrl = step.frameUrl?.replace(origin, "http://recorded.test") ?? null;
      }
      const first = steps[0];
      if (first) {
        steps.push({ ...first, url: unreachable });
      }
    },
    origin,
  );
  check(
    "--base-url moves the recorded application only, and a step that throws still prints its line and the summary",
    elsewhere.exitCode === 1 &&
      lineOf(elsewhere.output, "✗", exportSteps.length).includes(
        `goto: net::ERR_UNSAFE_PORT at ${unreachable}`,
      ) &&
      summaryHas(
        elsewhere.output,
        `${String(exportSteps.length)} of ${String(exportSteps.length + 1)} steps replayed`,
      ) &&
      summaryHas(elsewhere.output, "1 failed step"),
    elsewhere.output,
  );

  const pages = await replayVariant("pages", (steps) => {
    const navigation = steps[0];
    const pointed = steps[expectIndex];
    const fill = steps[indexOf(steps, "fill", 1)];
    const select = steps[indexOf(steps, "select")];
    if (!navigation || !pointed || !fill || !select) {
      throw new Error("The export lacks a step kind the page checks copy.");
    }
    const at = (template: EditableStep, path: string, kind: string, xpath: string, state = {}) => {
      if (template.target === null) {
        throw new Error("A step template needs a target.");
      }
      return {
        ...template,
        kind,
        url: `${origin}${path}`,
        frameUrl: null,
        target: {
          ...template.target,
          xpaths: [{ xpath, basis: "id", matches: 1 }],
          state: { ...template.target.state, ...state },
        },
      };
    };
    steps.push(
      { ...navigation, url: `${origin}/late` },
      at(pointed, "/late", "click", "//button[@id='late']"),
      at(pointed, "/late", "expect", "//div[@id='msg']", { text: "Terminé" }),
      { ...navigation, url: `${origin}/controls` },
      at(pointed, "/controls", "click", "//button[@id='remove']"),
      at(pointed, "/controls", "expect", "//span[@id='out']", { text: "Supprimé" }),
      at(fill, "/controls", "fill", "//input[@id='doc']", {
        value: String.raw`C:\fakepath\note.pdf`,
      }),
      at(select, "/controls", "select", "//select[@id='region']", { value: "Valais" }),
      at(select, "/controls", "select", "//select[@id='langs']", { value: "" }),
    );
  });
  const added = exportSteps.length;
  check(
    "a navigation the previous step did not reach is loaded directly and marked",
    lineOf(pages.output, "!", added).includes(
      "not reached by the previous step, loaded directly",
    ) && summaryHas(pages.output, "2 navigations loaded directly"),
    pages.output,
  );
  check(
    "a target rendered late is found, and a state that settles after a delay passes",
    lineOf(pages.output, "✓", added + 1) !== "" &&
      lineOf(pages.output, "✓", added + 2).includes("state as recorded"),
    pages.output,
  );
  check(
    "a confirm() is accepted, said on the line, and the confirmed action happens",
    lineOf(pages.output, "✓", added + 4).includes("dialog accepted") &&
      lineOf(pages.output, "✓", added + 5).includes("state as recorded"),
    pages.output,
  );
  check(
    "a file input is skipped and counted, not failed",
    lineOf(pages.output, "✓", added + 6).includes("file input, nothing uploaded") &&
      summaryHas(pages.output, "1 file input not uploaded"),
    pages.output,
  );
  check(
    "a select is chosen by its option text, and a cleared multiple select deselects all",
    lineOf(pages.output, "✓", added + 7) !== "" && lineOf(pages.output, "✓", added + 8) !== "",
    pages.output,
  );
  check(
    "the edited pages replay with no lost or failed step",
    pages.exitCode === 0 && summaryHas(pages.output, "0 lost steps"),
    pages.output,
  );
  const png = Buffer.from(zip.entries.get(shots[0] ?? "") ?? new Uint8Array(0));
  check("an exported image is a PNG", png.subarray(1, 4).toString() === "PNG");
  check(
    "no typed password anywhere in the export",
    !`${markdown}\n${jsonText}`.includes("secret-value"),
  );

  await app.bringToFront();
  await popup.open();
  await popup.waitText("#summary", (text) => text.includes("étape"));
  await popup.run(`document.querySelector('#steps li:last-child button').click(), 1`);
  await popup.waitText("#summary", (text) => text.includes(`${String(total)} étapes`));
  await popup.click("#export");
  await popup.waitText("#exported", exportEnded);
  const again = await downloadsDone(2);
  const exportedAgain = await readdir(dirname(zipPath));
  const markdownAgain = (await readExport(zipPath)).markdown;
  check(
    "exporting the recording again replaces its zip, with no renamed copy beside it",
    again.length === 2 &&
      again[1]?.filename === zipPath &&
      exportedAgain.length === 1 &&
      markdownAgain.includes(`## Step ${String(total)}:`) &&
      !markdownAgain.includes(`## Step ${String(total + 1)}:`),
    `${JSON.stringify(again)}\n${exportedAgain.join("\n")}`,
  );

  check(
    "the service worker logged no error, a script its CSP refuses included",
    workerErrors.length === 0,
    workerErrors.join("\n"),
  );

  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  let keys = ["pending"];
  for (let attempt = 0; attempt < 25 && keys.length > 0; attempt += 1) {
    await Bun.sleep(200);
    keys = await worker.evaluate(async () => Object.keys(await chrome.storage.local.get(null)));
  }
  check(
    "clearing removes the recording and its images; no setting was saved, so nothing remains",
    keys.length === 0 && (await popup.visible("#start-form")),
    keys.join(", "),
  );
  await app.getByLabel("Canton").selectOption("Valais");
  await Bun.sleep(1200);
  check("nothing is recorded after clearing", (await session()) === null);

  const closing = await context.newPage();
  await closing.goto(`${origin}/form`);
  await closing.bringToFront();
  await popup.open();
  await popup.start("Onglet fermé");
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  await settled();
  await closing.close();
  await app.bringToFront();
  // The service worker ends the recording when it hears the tab closed, at its own pace; the popup shows it as soon as
  // it is stored. What it shows is then read once, and each of the four facts printed if one fails.
  await popup.open();
  const endedSummary = await popup
    .waitText("#summary", (text) => text.startsWith("Terminé ·"), 20)
    .catch(() => popup.text("#summary"));
  const ended = await session();
  const resumeShown = await popup.visible("#resume");
  const pickShown = await popup.visible("#pick");
  check(
    "a recording whose tab is closed ends, and the popup offers to resume, not to point",
    ended?.recording === false && endedSummary.startsWith("Terminé ·") && resumeShown && !pickShown,
    `recording: ${String(ended?.recording)} · summary: ${endedSummary} · #resume shown: ${String(resumeShown)} · #pick shown: ${String(pickShown)}`,
  );
  await popup.click("#resume");
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  await app.getByLabel("Canton").selectOption("Fribourg");
  const moved = await settled();
  const activeTab = await worker.evaluate(
    async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id,
  );
  check(
    "resuming it records the active tab",
    moved?.recording === true &&
      moved.tabId === activeTab &&
      moved.tabId !== ended?.tabId &&
      moved.steps.at(-1)?.target?.state.value === "Fribourg",
    kindsOf(moved),
  );

  await app.goto("about:blank");
  await settled();
  await app.bringToFront();
  await popup.open();
  await popup.click("#pick");
  const refused = await popup.waitText("#error", (text) => text !== "").catch(() => "");
  check(
    "pointing at a page that cannot listen says so in the popup, which stays open",
    refused !== "" && (await popup.visible("#pick").catch(() => false)),
    refused,
  );
  await app.goto(`${origin}/form`);
  await app.bringToFront();
  await popup.open();
  await popup.click("#clear");
  for (let attempt = 0; attempt < 25 && (await session()) !== null; attempt += 1) {
    await Bun.sleep(200);
  }

  // A recording stored by 0.7.0: its `context` was a table or null, before it became the list of structures around.
  const earlier = {
    ...recorded,
    recording: false,
    endedAt: recorded?.startedAt ?? "",
    steps: (recorded?.steps ?? []).map((step) =>
      step.target === null ? step : { ...step, target: { ...step.target, context: null } },
    ),
  };
  await worker.evaluate(async (stored) => {
    await chrome.storage.local.set({ session: stored });
  }, earlier);
  await app.bringToFront();
  await popup.open();
  await popup.waitText("#summary", (text) => text === "Enregistrement illisible");
  const unreadableError = String(await popup.run(`document.querySelector('#error').textContent`));
  check(
    "a recording from an earlier version says so and offers only Effacer",
    unreadableError.startsWith(
      "Cet enregistrement vient d'une version précédente de Stepcapture, ou il est abîmé",
    ) &&
      (await popup.visible("#clear")) &&
      !(await popup.visible("#start-form")) &&
      !(await popup.visible("#export")),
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
