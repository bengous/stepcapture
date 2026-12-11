// What the tester types in an editable element and chooses with the keyboard is a step, and with the mask on it is
// remembered: where the page shows it again, it is masked in the text and covered in the screenshots. On the kit's
// `/typing` page: a note typed in an editor, on two lines, a word made bold by a button that keeps the focus in the
// editor (no second step), then published as a list by a button that empties the editor; a message typed after a
// zero-width space the editor holds, which the page sends and empties on Enter, as a chat does, and names in a button
// the tester clicks without the editor losing the focus; an editor in an open shadow root, whose text the page copies
// into a button's name and a line outside it; a title the page takes from its editor as it loses the focus to Tab and
// shows again with its accents decomposed (NFD), in capitals without them (`ß` as `SS`, its hyphens as another dash)
// and in a button's title; a
// select whose options take the focus (MUI's), opened and chosen with keys; one that keeps the focus and names its active option (Angular Material's, react-select),
// opened with Space and chosen with Enter; options that are buttons, which the browser clicks on Enter, chosen once.
// Then a text of 4000 words pasted in a text area, remembered whole, after which the last step is still recorded.
// Recorded masked and not masked, in Playwright's Chromium with the unpacked extension, exported through the popup,
// the zip read from disk; the unmasked export is replayed with `scripts/replay.ts`, but for the steps in the shadow
// root, which an XPath does not reach.
// Usage: bun e2e/typing.e2e.ts (after bun run build). `STEPCAPTURE_SHOTS=<folder>` keeps the last screenshot.
import { mkdir, writeFile } from "node:fs/promises";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import type { Page } from "playwright";
import { z } from "zod";

import { SessionSchema } from "../src/export/session.ts";
import { launch, popupDriver, readExport, startApp } from "./kit.ts";
import { coveredIn, inkIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";

const NOTE = ["Note-Secrete-4417", "Ligne-Deux-5528"];
const MESSAGE = "Message-Chat-6639";
const OMBRE = "Ombre-Secret-8801";
const TITRE = "Titre-Été-Straße-9902";
// The title as the page shows it again: its accents decomposed (NFD), and in capitals without them, `ß` as `SS`, each
// hyphen another dash between spaces.
const TITRE_NFD = TITRE.normalize("NFD");
const TITRE_CAPS = TITRE_NFD.replaceAll(/\p{M}/gu, "").toUpperCase().replaceAll("-", " \u2010 ");
const BUREAU = "Bureau-Sud-4432";
const VILLE = "Ville-Beta-5502";
const TAILLE = "Taille-Grande-3390";
// A text of thousands of words, pasted in a text area: remembered whole, it must not keep the steps after it from
// being recorded (Chromium refused it as a pattern).
const LONG = Array.from({ length: 4000 }, (_, index) => `mot${String(index)}`).join(" ");
const SECRETS = [...NOTE, MESSAGE, OMBRE, TITRE, BUREAU, VILLE, TAILLE, LONG];

// The steps, in order: what each acted on, as its kind and its name or role.
const EXPECTED = [
  "navigate",
  "click p",
  "fill Note",
  "click Gras",
  "click Publier",
  "click Message",
  "fill Message",
  `click Réagir à ${MESSAGE}`,
  "click Ombre",
  "fill Ombre",
  `click Envoyer ${OMBRE}`,
  "click Titre",
  "fill Titre",
  "click Bureau",
  `click ${BUREAU}`,
  "click Ville",
  `click ${VILLE}`,
  "click Choisir",
  `click ${TAILLE}`,
  "fill Long",
  "click Terminer",
];

const ExportedSteps = z.object({
  steps: z.array(
    z.object({
      kind: z.string(),
      shot: z.string().nullable(),
      target: z
        .object({
          description: z.object({ name: z.string(), role: z.string(), tag: z.string() }),
          state: z.object({ value: z.string().nullable() }),
        })
        .nullable(),
    }),
  ),
});

const { server, origin } = startApp();
const { context, worker, port, profile } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

async function stepCount(): Promise<number> {
  const stored: unknown = await worker.evaluate(async () => {
    const { session } = await chrome.storage.local.get("session");
    return session ?? null;
  });
  return SessionSchema.nullable().parse(stored)?.steps.length ?? 0;
}

/** Waits until the recording holds `count` steps, so that the page does not move on before their screenshots. */
async function stepsReach(count: number): Promise<void> {
  for (let attempt = 0; attempt < 100 && (await stepCount()) < count; attempt += 1) {
    await Bun.sleep(200);
  }
}

async function lastDownload(): Promise<
  { id: number; filename: string; state: string } | undefined
> {
  const [last] = await worker.evaluate(async () =>
    (await chrome.downloads.search({ orderBy: ["-startTime"], limit: 1 })).map(
      ({ id, filename, state }) => ({ id, filename, state }),
    ),
  );
  return last;
}

async function exported(before: number | undefined): Promise<string> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const last = await lastDownload();
    if (last !== undefined && last.id !== before && last.state === "complete") {
      return last.filename;
    }
    await Bun.sleep(200);
  }
  throw new Error("The export download did not complete.");
}

/** Where the page draws `text` in the element `selector` holds it in, a little taller than its glyphs. */
function textBox(app: Page, selector: string, text: string): Promise<Box | null> {
  return app.evaluate(
    ({ where, sought }) => {
      const element = [...document.querySelectorAll(where)].find((one) =>
        (one.textContent ?? "").includes(sought),
      );
      const node = element?.firstChild;
      if (node === null || node === undefined) {
        return null;
      }
      const at = (node.textContent ?? "").indexOf(sought);
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + sought.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x - 4, y: y - 4, width: width + 8, height: height + 8 };
    },
    { where: selector, sought: text },
  );
}

async function replay(zipPath: string): Promise<void> {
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
  const summary = output.trimEnd().split("\n").at(-1)?.split(" · ") ?? [];
  // An XPath does not enter a shadow root (README, Limits): the two steps on the editor in one are lost, and only they.
  const lost = output.split("\n").filter((line) => line.startsWith("✗"));
  check(
    "not masked: the export replays, the editors typed in again and each choice clicked after its select is opened, but in a shadow root",
    exitCode === 1 &&
      summary.includes(
        `${String(EXPECTED.length - 2)} of ${String(EXPECTED.length)} steps replayed`,
      ) &&
      lost.length === 2 &&
      lost.every((line) => line.includes('"Ombre"')),
    output,
  );
}

async function record(maskValues: boolean): Promise<void> {
  const how = maskValues ? "masked" : "not masked";
  const app = await context.newPage();
  await app.goto(`${origin}/typing`);
  await app.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = ${String(maskValues)}, 1`);
  await popup.start(`Saisie ${how}`);
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await stepsReach(1);

  // The note, on two lines, its second line made bold, then published: the editor's step comes with the bold button's,
  // and the bold, which changes no text, makes no second one as the editor loses the focus to the publish button.
  await app.locator("#note").click();
  await app.keyboard.type(NOTE[0] ?? "");
  await app.keyboard.press("Enter");
  await app.keyboard.type(NOTE[1] ?? "");
  await app.keyboard.press("Shift+Home");
  await app.locator("#bold").click();
  await app.locator("#publish").click();
  await stepsReach(5);
  // The message, sent and emptied by the page on Enter, then named by a button that leaves the focus in the editor:
  // nothing but the step tells the recorder the message was taken.
  await app.locator("#message").click();
  await app.keyboard.press("End");
  await app.keyboard.type(MESSAGE);
  await app.keyboard.press("Enter");
  await app.locator("#react").click();
  await stepsReach(8);
  // The editor in a shadow root, left for the button that repeats it.
  await app.locator("#shadow div").click();
  await app.keyboard.type(OMBRE);
  await app.locator("#shadow-send").click();
  await stepsReach(11);
  // The title, left by Tab for the select: the page empties its editor as it loses the focus.
  await app.locator("#title").click();
  await app.keyboard.type(TITRE);
  await app.keyboard.press("Tab");
  await stepsReach(13);
  // Bureau: Enter opens it and moves the focus to its first option, ArrowDown to the second, Enter chooses it.
  for (const key of ["Enter", "ArrowDown", "Enter"]) {
    await app.keyboard.press(key);
  }
  await stepsReach(15);
  // Ville: Space opens it, the focus stays on it, ArrowDown makes the second option active, Enter chooses it.
  await app.locator("#ville").focus();
  for (const key of [" ", "ArrowDown", "Enter"]) {
    await app.keyboard.press(key);
  }
  await stepsReach(17);
  // Taille: opened with a click, its second option a button that Enter clicks.
  await app.locator("#taille").click();
  await app.keyboard.press("ArrowDown");
  await app.keyboard.press("Enter");
  await stepsReach(19);
  await Bun.sleep(700);
  await app.locator("#long").click();
  await app.keyboard.insertText(LONG);
  await app.locator("#done").click();
  const shown = {
    published: await textBox(app, "#published li", NOTE[0] ?? ""),
    publishedSecond: await textBox(app, "#published li", NOTE[1] ?? ""),
    chat: await textBox(app, "#chat li", MESSAGE),
    shadow: await textBox(app, "#shadow-shown", OMBRE),
    title: await textBox(app, "#title-shown", TITRE_NFD),
    titleCaps: await textBox(app, "#title-shown", TITRE_CAPS),
    bureau: await textBox(app, "#bureau-picked", BUREAU),
    ville: await textBox(app, "#ville-picked", VILLE),
    taille: await textBox(app, "#taille-picked", TAILLE),
  };
  await stepsReach(EXPECTED.length);
  await Bun.sleep(1500);

  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const before = (await lastDownload())?.id;
  await popup.click("#export");
  const zipPath = await exported(before);
  const zip = await readExport(zipPath);
  const steps = ExportedSteps.parse(JSON.parse(zip.json)).steps;
  const said = steps.map(({ kind, target }) =>
    target === null
      ? kind
      : `${kind} ${target.description.name || target.description.role || target.description.tag}`,
  );
  const expected = maskValues
    ? EXPECTED.map((line) => SECRETS.reduce((text, secret) => text.replace(secret, "••••"), line))
    : EXPECTED;
  check(
    `${how}: the typing in each editor is a fill step once left, each keyboard choice a click on its select then on its option, the option that is a button once`,
    JSON.stringify(said) === JSON.stringify(expected),
    said.join("\n"),
  );
  const values = steps
    .filter(({ kind }) => kind === "fill")
    .map(({ target }) => target?.state.value);
  check(
    `${how}: each editor's step holds its text${maskValues ? " masked" : ""}: the note's two lines, the message's editor emptied, the shadow root's, the title's before the page took it, the long text's`,
    JSON.stringify(values) ===
      JSON.stringify(
        maskValues
          ? ["••••", "••••", "••••", "••••", "••••"]
          : [NOTE.join("\n"), "", OMBRE, TITRE, LONG],
      ),
    JSON.stringify(values),
  );

  const last = steps.at(-1);
  const data = last?.shot === null || last === undefined ? undefined : zip.entries.get(last.shot);
  const image =
    data === undefined ? null : `data:image/png;base64,${Buffer.from(data).toString("base64")}`;
  const kept = process.env["STEPCAPTURE_SHOTS"];
  if (kept !== undefined && kept !== "" && data !== undefined) {
    await mkdir(kept, { recursive: true });
    await writeFile(join(kept, `typing-${maskValues ? "on" : "off"}.png`), data);
  }
  const ink: Record<string, number> = {};
  const cover: Record<string, number> = {};
  for (const [name, box] of Object.entries(shown)) {
    ink[name] = await inkIn(app, image, box);
    cover[name] = await coveredIn(app, image, box);
  }
  check(
    `${how}: where the page shows again what was typed or chosen, the last screenshot ${maskValues ? "covers it" : "shows it"}`,
    image !== null &&
      Object.keys(shown).every((name) =>
        maskValues ? ink[name] === 0 && (cover[name] ?? 0) > 0 : (ink[name] ?? 0) > 0,
      ),
    `dark ${JSON.stringify(ink)}, covered ${JSON.stringify(cover)}`,
  );
  if (maskValues) {
    const written = [...SECRETS, TITRE_NFD, TITRE_CAPS].filter(
      (value) =>
        zip.markdown.toLowerCase().includes(value.toLowerCase()) ||
        zip.json.toLowerCase().includes(value.toLowerCase()) ||
        zip.html.toLowerCase().includes(value.toLowerCase()),
    );
    check(
      `${how}: steps.md, steps.json and steps.html hold nothing typed in an editor or chosen with the keyboard`,
      written.length === 0,
      written.join(", "),
    );
  } else {
    await replay(zipPath);
  }
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await app.close();
}

try {
  await record(true);
  await record(false);
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
