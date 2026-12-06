// A typed field's cover does not stay on the next view the page shows as the field is left (#36), and never lets the
// value show to avoid it. On the kit's `/route` page, a sign-in whose field is left by a button that replaces the form
// with a green view at once, as saucedemo's does, the step's screenshot then showing the green view; one that does it a
// moment after, the screenshot showing the form, but the next ones the green view; one whose view is drawn late, the
// page holding its main thread after it removed the form; and one that sends the form, loading the next document. Recorded masked with a typed name, not masked with a password, which is covered
// either way; exported through the popup, the zip read from disk, and each field's screenshot read where it stood.
// Usage: bun e2e/shot-route.e2e.ts (after bun run build). `STEPCAPTURE_SHOTS=<folder>` keeps the screenshots read.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { SessionSchema } from "../src/session.ts";
import { launch, popupDriver, readExport, startApp } from "./kit.ts";
import { colourIn, coveredIn, inkIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";

const NAME = "Nom-Route-8642";
const PASSWORD = "Pw-Route-9753";
// The next view's fill, #2f9e44.
const NEXT: readonly [number, number, number] = [0x2f, 0x9e, 0x44];

const ExportedSteps = z.object({
  steps: z.array(
    z.object({
      kind: z.string(),
      shot: z.string().nullable(),
      shotError: z.string().nullable().optional(),
      target: z.object({ description: z.object({ name: z.string() }) }).nullable(),
    }),
  ),
});

const { server, origin } = startApp();
// Whether a step's screenshot showed the next view, by way the page changed: the race the fix is for was run.
const showedNext: Partial<Record<string, boolean>> = {};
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

/** Waits until no step has come for a while: every screenshot asked for is taken. */
async function settled(): Promise<void> {
  let count = -1;
  for (let quiet = 0; quiet < 3;) {
    await Bun.sleep(600);
    const now = await stepCount();
    quiet = now === count ? quiet + 1 : 0;
    count = now;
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

type Way = "at once" | "a moment after" | "drawn late" | "next document";

const BUTTONS: Readonly<Record<Way, string>> = {
  "at once": "#enter",
  "a moment after": "#enter-after",
  "drawn late": "#enter-late",
  "next document": "#send",
};

async function record(maskValues: boolean, ways: readonly Way[]): Promise<void> {
  const how = maskValues ? "masked" : "not masked";
  const [selector, value] = maskValues ? ["#user", NAME] : ["#pass", PASSWORD];
  const app = await context.newPage();
  await app.goto(`${origin}/route`);
  await app.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = ${String(maskValues)}, 1`);
  await popup.start(`Connexion ${how}`);
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();
  const boxes: (Box | null)[] = [];
  for (const way of ways) {
    await app.goto(`${origin}/route`);
    await settled();
    // The click's screenshot comes 350 ms after it and holds the next turn: the field's waits 600 ms more.
    await app.locator("#prepare").click();
    await app.locator(selector).fill(value);
    boxes.push(await app.locator(selector).boundingBox());
    await app.locator(BUTTONS[way]).click();
    await settled();
  }

  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const before = (await lastDownload())?.id;
  await popup.click("#export");
  const zipPath = await exported(before);
  const zip = await readExport(zipPath);
  const steps = ExportedSteps.parse(JSON.parse(zip.json)).steps;
  const fills = steps.filter((step) => step.kind === "fill");
  const kept = process.env["STEPCAPTURE_SHOTS"];
  for (const [index, way] of ways.entries()) {
    const shot = fills[index]?.shot;
    const data = shot === null || shot === undefined ? undefined : zip.entries.get(shot);
    const image =
      data === undefined ? null : `data:image/png;base64,${Buffer.from(data).toString("base64")}`;
    if (data !== undefined && kept !== undefined && kept !== "") {
      await mkdir(kept, { recursive: true });
      await writeFile(
        join(kept, `route-${maskValues ? "on" : "off"}-${way.replaceAll(" ", "-")}.png`),
        data,
      );
    }
    const box = boxes[index] ?? null;
    // Whether the image shows the next view, read below the field, where no cover of it reaches.
    const below = box === null ? null : { ...box, y: box.y + box.height + 30, height: 20 };
    const next = await colourIn(app, image, below, NEXT);
    const covered = await coveredIn(app, image, box);
    const ink = await inkIn(app, image, box);
    const detail = `next view ${String(next)}, covered ${String(covered)}, ink ${String(ink)}; ${fills.map(({ shot: one, shotError }) => one ?? shotError ?? "").join(", ")}`;
    // The image shows either the form, its value then covered, or the next view, uncovered where the field stood.
    console.log(
      `     (${how}, ${way}: the image shows ${next > 0 ? "the next view" : "the form"})`,
    );
    showedNext[way] ||= next > 0;
    check(
      `${how}, next view ${way}: the field's screenshot shows no value where the field stood, and no cover on the next view`,
      image !== null &&
        (next > 0 ? covered === 0 : covered > 0 || !maskValues) &&
        (ink === 0 || !maskValues),
      detail,
    );
  }
  check(
    `${how}: steps.md and steps.json ${maskValues ? "hold no value typed" : "hold no password"}`,
    !zip.markdown.includes(value) && !zip.json.includes(value),
  );
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await app.close();
}

try {
  await record(true, ["at once", "a moment after", "drawn late", "next document"]);
  await record(false, ["at once", "next document"]);
  check(
    "a typed field's screenshot showed the next view the page drew at once, at least once",
    showedNext["at once"] === true,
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
