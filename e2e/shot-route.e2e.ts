// A typed field left by what changes the page keeps its cover in its screenshot, whatever the screen shows by then
// (#36: the grey box may stand over the next view; it is never removed). The screen can show a view the document no
// longer holds: a view transition keeps the old view on screen over the new document, and a capture made during one is
// taken again once it ends (#60). On the kit's `/route` page, a sign-in whose field is left by a button that replaces
// the form with a green view at once, as saucedemo's does, a moment after, holding its main thread for a while after,
// or inside a view transition that keeps the old view 1.5 s; one that sends the form, loading the next document; the
// same sent into a transition across documents (`/route-vt`), and once more by a tester who goes on 900 ms after it ends
// (`/route-vt?soon`), whose steps that saw the transition all keep their screenshot; and the sign-in in a frame, whose own transition holds
// its old view (`/route-framed`), or in a frame of another origin (`/route-framed-other`); and a page that goes to
// another address as its transition ends (`/route?moved`), whose screenshots taken during it are not kept, with the
// reason. Recorded masked, exported through the popup, the zip read from disk, each field's
// screenshot read where it stood: covered, no value drawn; and in a transition, the screenshot of the click made while
// it holds the old view: no value drawn.
// Usage: bun e2e/shot-route.e2e.ts (after bun run build). `STEPCAPTURE_SHOTS=<folder>` keeps the screenshots read.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { SessionSchema } from "../src/export/session.ts";
import { launch, popupDriver, readExport, startApp } from "./kit.ts";
import { colourIn, coveredIn, inkIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";

const NAME = "Nom-Route-8642";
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
// Whether a step's screenshot showed the next view, by way the page changed.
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

async function storedSteps(): Promise<readonly { readonly kind: string }[]> {
  const stored: unknown = await worker.evaluate(async () => {
    const { session } = await chrome.storage.local.get("session");
    return session ?? null;
  });
  return SessionSchema.nullable().parse(stored)?.steps ?? [];
}

async function stepCount(): Promise<number> {
  return (await storedSteps()).length;
}

/**
 * Waits until the recording holds `count` fill steps. A step is stored once its screenshot is taken, or given up: one
 * taken during a view transition waits for its end, longer than `settled` waits without a step.
 */
async function fillsStored(count: number): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if ((await storedSteps()).filter((step) => step.kind === "fill").length >= count) {
      return;
    }
    await Bun.sleep(200);
  }
  throw new Error(`The recording did not get its fill step ${String(count)}.`);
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

type Way =
  | "at once"
  | "a moment after"
  | "drawn late"
  | "in a view transition"
  | "next document"
  | "next document in a view transition"
  | "next document in a view transition, left soon after"
  | "in a frame's view transition"
  | "in a view transition of a frame of another origin"
  | "moved on as a view transition ends";

const BUTTONS: Readonly<Record<Way, string>> = {
  "at once": "#enter",
  "a moment after": "#enter-after",
  "drawn late": "#enter-late",
  "in a view transition": "Enter",
  "next document": "#send",
  "next document in a view transition": "#send",
  "next document in a view transition, left soon after": "#send",
  "in a frame's view transition": "Enter",
  "in a view transition of a frame of another origin": "Enter",
  "moved on as a view transition ends": "Enter",
};

const PAGES: Partial<Record<Way, string>> = {
  "next document in a view transition": "route-vt",
  "next document in a view transition, left soon after": "route-vt?soon",
  "in a frame's view transition": "route-framed",
  "in a view transition of a frame of another origin": "route-framed-other",
  "moved on as a view transition ends": "route?moved",
};

const FRAMED: ReadonlySet<Way> = new Set([
  "in a frame's view transition",
  "in a view transition of a frame of another origin",
]);

// The way whose page goes to another address as its transition ends, before the screenshots taken during it could be
// taken again: they are not kept, and say why.
const MOVED: Way = "moved on as a view transition ends";

// The way whose next document goes to another address soon after its transition ends: every step whose capture saw
// the transition is served by the one capture taken as it ends, before the page moves on.
const SOON: Way = "next document in a view transition, left soon after";

// The ways whose next click is captured while a view transition holds the old view: its image is taken again once
// the transition ends, and shows no value (#60).
const IN_TRANSITION: ReadonlySet<Way> = new Set([
  "in a view transition",
  "next document in a view transition",
  "next document in a view transition, left soon after",
  "in a frame's view transition",
  "in a view transition of a frame of another origin",
  "moved on as a view transition ends",
]);

async function record(ways: readonly Way[]): Promise<void> {
  const app = await context.newPage();
  await app.goto(`${origin}/route`);
  await app.bringToFront();
  await popup.open();
  await popup.run("document.querySelector('#mask').checked = true, 1");
  await popup.start("Connexion");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();
  const boxes: (Box | null)[] = [];
  for (const [index, way] of ways.entries()) {
    await app.goto(`${origin}/${PAGES[way] ?? "route"}`);
    await settled();
    const field = FRAMED.has(way)
      ? app.frameLocator("#framed").locator("#user")
      : app.locator("#user");
    await field.fill(NAME);
    boxes.push(await field.boundingBox());
    if (BUTTONS[way] === "Enter") {
      // The field's step comes with the next click, whose screenshot shows the old view the transition still holds.
      await app.keyboard.press("Enter");
      await Bun.sleep(300);
      await app.mouse.click(900, 600);
    } else {
      // The button's own screenshot, 350 ms later, may still show the form the page no longer holds.
      await app.locator(BUTTONS[way]).click();
    }
    await fillsStored(index + 1);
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
      await writeFile(join(kept, `route-${way.replaceAll(" ", "-")}.png`), data);
    }
    const box = boxes[index] ?? null;
    // Whether the image shows the next view, read below the field, where no cover of it reaches.
    const below = box === null ? null : { ...box, y: box.y + box.height + 30, height: 20 };
    const next = await colourIn(app, image, below, NEXT);
    const covered = await coveredIn(app, image, box);
    const ink = await inkIn(app, image, box);
    console.log(`     (${way}: the image shows ${next > 0 ? "the next view" : "the form"})`);
    showedNext[way] ||= next > 0;
    // A frame's fields are measured when its step reaches the service worker, after the page changed: taken during
    // the frame's transition, its image is taken again once the transition ends, and needs no cover.
    const framed = FRAMED.has(way);
    if (way === MOVED) {
      const error = fills[index]?.shotError ?? "";
      check(
        `next view ${way}: the field's step has no screenshot, and says the page moved on`,
        image === null && error.includes("moved on"),
        `image ${image === null ? "none" : "kept"}, ${error}`,
      );
    } else {
      check(
        `next view ${way}: the field's screenshot ${framed ? "" : "keeps its cover where the field stood, and "}shows no value`,
        image !== null && (covered > 0 || framed) && ink === 0,
        `next view ${String(next)}, covered ${String(covered)}, ink ${String(ink)}`,
      );
    }
    if (way === SOON) {
      // The fill, the button's click and the next document's navigation all saw the transition.
      const fill = fills[index];
      const following = fills[index + 1];
      const after = steps.slice(
        fill === undefined ? steps.length : steps.indexOf(fill),
        following === undefined ? steps.length : steps.indexOf(following),
      );
      const lost = after.filter((step) => step.shot === null);
      check(
        `next view ${way}: every step until the page moved on keeps its screenshot`,
        after.length > 1 && lost.length === 0,
        `${String(after.length)} step(s), without screenshot: ${lost.map((step) => `${step.kind} (${step.shotError ?? ""})`).join(", ")}`,
      );
    }
    if (IN_TRANSITION.has(way)) {
      const fill = fills[index];
      const click = steps
        .slice(fill === undefined ? steps.length : steps.indexOf(fill) + 1)
        .find((step) => step.kind === "click");
      const clicked = click?.shot ?? null;
      const clickData = clicked === null ? undefined : zip.entries.get(clicked);
      const clickImage =
        clickData === undefined
          ? null
          : `data:image/png;base64,${Buffer.from(clickData).toString("base64")}`;
      if (clickData !== undefined && kept !== undefined && kept !== "") {
        await writeFile(join(kept, `route-${way.replaceAll(" ", "-")}-click.png`), clickData);
      }
      const clickInk = await inkIn(app, clickImage, box);
      if (way === MOVED) {
        check(
          `next view ${way}: the click made during the transition has no screenshot, and says the page moved on`,
          clickImage === null && (click?.shotError ?? "").includes("moved on"),
          `image ${clickImage === null ? "none" : "kept"}, ${click?.shotError ?? ""}`,
        );
        continue;
      }
      check(
        `next view ${way}: the click made while the transition holds the old view has a screenshot that shows no value`,
        clickImage !== null && clickInk === 0,
        `ink ${String(clickInk)}, ${click?.shotError ?? ""}`,
      );
    }
  }
  check(
    "steps.md, steps.json and steps.html hold no value typed",
    !zip.markdown.includes(NAME) && !zip.json.includes(NAME) && !zip.html.includes(NAME),
  );
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await app.close();
}

try {
  await record([
    "at once",
    "a moment after",
    "drawn late",
    "in a view transition",
    "next document",
    "next document in a view transition",
    "next document in a view transition, left soon after",
    "in a frame's view transition",
    "in a view transition of a frame of another origin",
    "moved on as a view transition ends",
  ]);
  // Which view the step's image shows is a race the page and the capture run: said, not checked.
  console.log(
    `     (the image showed the next view the page drew at once: ${showedNext["at once"] === true ? "yes" : "no"})`,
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
