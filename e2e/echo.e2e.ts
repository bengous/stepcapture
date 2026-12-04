// What a page repeats of a typed value stays out of what Stepcapture produces, in Playwright's Chromium with the
// unpacked extension, on a sign-in form as Angular renders it in a development build (e2e/material-app.ts): the
// password and a PIN mirrored in `ng-reflect-model`, on the field and on a wrapping component's host, and a user name
// mirrored the same way. Recorded with values masked, then not: the popup's lines, an element card copied from the
// password field, and the export zip on disk, extracted and searched with grep for each secret.
// Usage: bun e2e/echo.e2e.ts (after bun run build)
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { SessionSchema } from "../src/session.ts";
import { launch, popupDriver, readExport, startApp } from "./kit.ts";

const USER = "agent.dupont-4417";
const PASSWORD = "Pw-Secret-Lausanne-2024-ABCDEFGHIJ-0042";
const PIN = "PIN-80417";
// Angular cuts a mirrored value to 30 characters.
const SECRETS = [PASSWORD, PASSWORD.slice(0, 30), PIN];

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

async function stepCount(): Promise<number> {
  const stored: unknown = await worker.evaluate(async () => {
    const { session } = await chrome.storage.local.get("session");
    return session ?? null;
  });
  return SessionSchema.nullable().parse(stored)?.steps.length ?? 0;
}

/** Waits until no step has arrived for a while: each step waits for its screenshot. */
async function settled(): Promise<void> {
  let count = -1;
  for (let quiet = 0; quiet < 3;) {
    await Bun.sleep(600);
    const now = await stepCount();
    quiet = now === count ? quiet + 1 : 0;
    count = now;
  }
}

async function exported(): Promise<string> {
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

/** The files of the extracted export in which `grep` finds `text`, by name. */
function filesHolding(folder: string, text: string): string[] {
  const run = Bun.spawnSync(["grep", "-rlF", "--", text, folder], { stdout: "pipe" });
  return run.stdout
    .toString()
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.slice(folder.length + 1));
}

async function cardOfPassword(app: Awaited<ReturnType<typeof context.newPage>>): Promise<string> {
  await app.evaluate(() => navigator.clipboard.writeText(""));
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}/*` });
    if (tab?.id === undefined) {
      throw new Error("No test tab.");
    }
    await chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 });
  }, origin);
  await Bun.sleep(200);
  await app.locator("#mat-input-1").click();
  let card = "";
  for (let attempt = 0; attempt < 50 && !card.startsWith("## Element:"); attempt += 1) {
    await Bun.sleep(100);
    card = await app.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  }
  // A second click within GESTURE_MS (src/pointing.ts) would be the rest of the pointing gesture.
  await Bun.sleep(700);
  return card;
}

async function record(maskValues: boolean): Promise<void> {
  const how = maskValues ? "masked" : "not masked";
  const app = await context.newPage();
  await app.goto(`${origin}/sign-in`);
  await app.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = ${String(maskValues)}, 1`);
  await popup.start(maskValues ? "Connexion masquée" : "Connexion");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();

  await app.getByLabel("Nom d'utilisateur").fill(USER);
  await app.getByLabel("Mot de passe").fill(PASSWORD);
  await app.getByLabel("Code PIN").fill(PIN);
  await app.getByLabel("Nom d'utilisateur").focus();
  const echoes = await app.evaluate(() =>
    [...document.querySelectorAll("[ng-reflect-model]")].map((one) =>
      one.getAttribute("ng-reflect-model"),
    ),
  );
  check(
    `${how}: the page mirrors each typed value as Angular does`,
    JSON.stringify(echoes) === JSON.stringify([USER, PASSWORD.slice(0, 30), PIN]),
    JSON.stringify(echoes),
  );
  const card = await cardOfPassword(app);
  await app.getByRole("button", { name: "Se connecter" }).click();
  await app.getByText("Connecté").waitFor();
  await settled();

  check(
    `${how}: the card of the password field masks its echo and holds no secret`,
    card.startsWith("## Element:") &&
      card.includes(`ng-reflect-model="••••"`) &&
      SECRETS.every((secret) => !card.includes(secret)) &&
      (!maskValues || !card.includes(USER)),
    card,
  );

  await popup.open();
  await popup.waitText("#summary", (text) => text.includes("étape"));
  const lines = String(
    await popup.run(
      `[...document.querySelectorAll('#steps li')].map((line) => line.textContent).join('\\n')`,
    ),
  );
  check(
    `${how}: the popup's step lines hold no secret${maskValues ? " and no typed value" : ""}`,
    lines.includes("Mot de passe") &&
      SECRETS.every((secret) => !lines.includes(secret)) &&
      lines.includes(USER) === !maskValues,
    lines,
  );

  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  await popup.click("#export");
  await popup.waitText("#exported", (text) => text.startsWith("Exporté"));
  const zipPath = await exported();
  check(
    `${how}: the export lands in the test profile`,
    zipPath.startsWith(`${downloads}/`),
    zipPath,
  );
  const { markdown, json } = await readExport(zipPath);
  const steps = z
    .object({
      steps: z.array(
        z.object({
          kind: z.string(),
          target: z.object({ xpaths: z.array(z.object({ xpath: z.string() })) }).nullable(),
        }),
      ),
    })
    .parse(JSON.parse(json)).steps;
  check(
    `${how}: the three fields and the click were recorded`,
    steps.filter(({ kind }) => kind === "fill").length === 3 &&
      steps.some(({ kind }) => kind === "click"),
    JSON.stringify(steps.map(({ kind }) => kind)),
  );
  const xpaths = steps.flatMap(({ target }) => target?.xpaths.map(({ xpath }) => xpath) ?? []);
  check(
    `${how}: no XPath candidate holds a secret`,
    xpaths.length > 0 &&
      xpaths.every((xpath) => SECRETS.every((secret) => !xpath.includes(secret))),
    xpaths.join("\n"),
  );
  const masked = (markdown.match(/ng-reflect-model="••••"/gu) ?? []).length;
  check(
    `${how}: steps.md keeps each echo by its name, masked where its value is`,
    maskValues
      ? masked > 0 && !markdown.includes(`ng-reflect-model="${USER}"`)
      : masked > 0 && markdown.includes(`ng-reflect-model="${USER}"`),
    markdown,
  );

  const folder = await mkdtemp(join(tmpdir(), "stepcapture-echo-"));
  try {
    const unzip = Bun.spawnSync(["unzip", "-q", zipPath, "-d", folder], { stderr: "pipe" });
    check(`${how}: the zip extracts`, unzip.exitCode === 0, unzip.stderr.toString());
    for (const secret of SECRETS) {
      const holding = filesHolding(folder, secret);
      check(
        `${how}: grep finds "${secret}" in no extracted file`,
        holding.length === 0,
        holding.join("\n"),
      );
    }
    const userFiles = filesHolding(folder, USER);
    check(
      `${how}: grep finds the user name ${maskValues ? "in no file" : "in steps.md and steps.json"}`,
      maskValues
        ? userFiles.length === 0
        : userFiles.includes("steps.md") && userFiles.includes("steps.json"),
      userFiles.join("\n"),
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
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
