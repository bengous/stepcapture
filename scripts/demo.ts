// Records the README's demo GIF: a tester's run on the local demo application, with native keys and pointer in a
// shown Chromium on a seat (`e2e/seat.ts`), filmed, then cut to 960 × 600 and captioned with ffmpeg. The run masks
// typed values, records a form, points at an expected result, shows the popup's step list, exports the zip, shows
// its `steps.md` beside a masked screenshot, then copies one element's card. The page's prompt for the expected
// result is typed natively when the seat lets it, else answered through Playwright: the caption says it is typed.
// Usage: bun run build && bun scripts/demo.ts [docs/demo.gif] [--seat agentws|x] [--keep FOLDER]
// Needs ffmpeg with libfreetype and fontconfig, and Xvfb or agentws: a cloud session of this repository has them.
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type { Dialog, Locator } from "playwright";

import {
  definedEnv,
  launch,
  popupDriver,
  readExport,
  startApp,
  VALIDATION_FRAME,
} from "../e2e/kit.ts";
import { seatFor } from "../e2e/seat.ts";
import { cardPage, exportPage, film, WINDOW } from "./demo-film.ts";

const NOTE = "Un message confirme la création";
const HTML = "text/html; charset=utf-8";

function option(name: string): string | null {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : (process.argv[index + 1] ?? null);
}
const positional = process.argv.slice(2).find((argument, index, all) => {
  const before = all[index - 1];
  return !argument.startsWith("--") && before !== "--seat" && before !== "--keep";
});
const output = resolve(positional ?? "docs/demo.gif");
const work = option("--keep") ?? (await mkdtemp(join(tmpdir(), "stepcapture-demo-")));
await mkdir(work, { recursive: true });

const seat = await seatFor(option("--seat"));
if (seat.name === "agentws") {
  console.log(
    "On agentws the window is the session's: the crop assumes it starts at the top-left corner.",
  );
}
const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

// The profile is written here rather than by the kit, to turn off the translation bar a French page opens.
const profile = await mkdtemp(join(tmpdir(), "stepcapture-demo-profile-"));
await mkdir(join(profile, "Default"), { recursive: true });
await writeFile(
  join(profile, "Default", "Preferences"),
  JSON.stringify({
    download: { default_directory: join(profile, "Downloads"), prompt_for_download: false },
    profile: { password_manager_leak_detection: false },
    translate: { enabled: false },
  }),
);

const { server, origin } = startApp();
/** The export and the card, shown at the end on pages of their own, served beside the demo application. */
const shown = new Map<string, { type: string; body: Blob | string }>();
const viewer = Bun.serve({
  port: 0,
  fetch(request) {
    const found = shown.get(new URL(request.url).pathname);
    return found === undefined
      ? new Response("", { status: 404 })
      : new Response(found.body, { headers: { "content-type": found.type } });
  },
});
const viewerOrigin = `http://127.0.0.1:${String(viewer.port)}`;

const { context, worker, port, downloads } = await launch({
  headless: false,
  viewport: null,
  profile,
  env: { ...definedEnv(), ...seat.env },
  args: [
    ...seat.args,
    `--window-size=${String(WINDOW.width)},${String(WINDOW.height)}`,
    "--lang=fr",
    "--no-first-run",
  ],
});
const popup = popupDriver(worker, port);
const page = context.pages()[0] ?? (await context.newPage());

const filmed = await film(seat, work);
const { caption } = filmed;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Screen position of the page's top-left corner, read by moving the seat's pointer over the page. */
async function pageOrigin(): Promise<Point> {
  await page.evaluate(() => {
    document.addEventListener("mousemove", (event) => {
      document.documentElement.setAttribute(
        "data-pointer",
        `${String(event.clientX)},${String(event.clientY)}`,
      );
    });
  });
  await seat.move(640, 500);
  await sleep(300);
  const [x = 0, y = 0] = (
    await page.evaluate(() => document.documentElement.getAttribute("data-pointer") ?? "0,0")
  )
    .split(",")
    .map(Number);
  return { x: 640 - x, y: 500 - y };
}

async function clickOn(corner: Point, locator: Locator, pause = 700): Promise<void> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error(`${String(locator)} is not on screen.`);
  }
  const x = corner.x + box.x + box.width / 2;
  const y = corner.y + box.y + box.height / 2;
  await seat.move(x - 60, y - 30);
  await sleep(250);
  await seat.move(x, y);
  await sleep(350);
  await seat.click(x, y);
  await sleep(pause);
}

/** Types as a person does, a character at a time. */
async function typeSlowly(text: string): Promise<void> {
  for (const character of text) {
    await seat.type(character);
    await sleep(70);
  }
}

const picking = () =>
  page.evaluate(() =>
    [...document.documentElement.children].some(
      (node) => node instanceof HTMLDivElement && node.style.borderColor === "rgb(217, 72, 15)",
    ),
  );

async function pointWith(letter: string): Promise<void> {
  for (let press = 0; press < 3 && !(await picking()); press += 1) {
    await seat.shortcut(letter);
    await sleep(800);
  }
  if (!(await picking())) {
    throw new Error(`Alt+Shift+${letter.toUpperCase()} started no pointing.`);
  }
}

async function exportedZip(): Promise<string> {
  const root = join(downloads, "stepcapture");
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const zip = (await readdir(root).catch((): string[] => [])).find((name) =>
      name.endsWith(".zip"),
    );
    if (zip !== undefined) {
      return join(root, zip);
    }
    await sleep(200);
  }
  throw new Error("No export reached the downloads folder.");
}

let failed = false;
try {
  await page.goto(`${origin}/form`);
  await sleep(1200);
  const corner = await pageOrigin();
  await seat.move(900, 300);

  caption("Alt+Shift+S opens Stepcapture: name the scenario, mask typed values, start");
  await sleep(1500);
  await seat.shortcut("s");
  await popup.attach();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if ((await popup.run('document.activeElement?.id ?? ""')) === "name") {
      break;
    }
    await sleep(100);
  }
  await sleep(500);
  await typeSlowly("Créer un employé");
  await sleep(500);
  await popup.click("#mask");
  await sleep(1300);
  await seat.press("Return");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await sleep(1500);
  await seat.press("Escape");
  await sleep(800);

  caption("Test by hand: each click, field and page becomes a step with a screenshot");
  const field = await page.getByLabel("Nom").boundingBox();
  await clickOn(corner, page.getByLabel("Nom"));
  await typeSlowly("Dupont");
  await clickOn(corner, page.getByLabel("Canton"), 400);
  await seat.press("Down");
  await sleep(300);
  await seat.press("Return");
  await sleep(700);
  await clickOn(corner, page.getByLabel("Actif"));
  await clickOn(
    corner,
    page.frameLocator(VALIDATION_FRAME).getByRole("button", { name: "Confirmer la validation" }),
    900,
  );
  await clickOn(corner, page.locator('form[action="/done"] button[type=submit]'));
  await page.waitForURL(`${origin}/done`);
  await sleep(1500);

  caption("Alt+Shift+E: point at what proves the result, write it in your own words");
  await sleep(800);
  await pointWith("e");
  await sleep(800);
  const prompted = new Promise<Dialog>((settle) => {
    page.once("dialog", settle);
  });
  await clickOn(corner, page.locator(".toast"), 300);
  const dialog = await prompted;
  await sleep(900);
  await typeSlowly(NOTE);
  await sleep(700);
  await seat.press("Return");
  await sleep(600);
  // Where the native Return did not reach the prompt, it is answered with the same words.
  await dialog.accept(NOTE).catch(() => null);
  await sleep(1500);

  caption("The popup lists the steps; typed and chosen values are masked");
  await seat.shortcut("s");
  await popup.attach();
  await sleep(3500);
  caption("Terminer, review, then Valider et exporter: one zip in Downloads");
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  await sleep(1800);
  await popup.click("#export");
  const exported = await popup.waitText("#exported", (text) => text.startsWith("Exporté"));
  console.log(exported);
  await sleep(3200);
  await seat.press("Escape");

  const zip = await readExport(await exportedZip());
  const fill = [...zip.entries.keys()].find((name) => /^step-02\.(png|jpg)$/u.test(name));
  if (fill === undefined) {
    throw new Error("The export holds no screenshot of step 2.");
  }
  shown.set("/step.png", {
    type: "image/png",
    body: new Blob([new Uint8Array(zip.entries.get(fill) ?? [])]),
  });
  shown.set("/export", { type: HTML, body: exportPage(zip.markdown, fill, field) });
  caption("steps.md: each step's element, XPaths and context; the name typed reads ••••");
  await page.goto(`${viewerOrigin}/export`);
  await sleep(5500);

  caption("Alt+Shift+F copies one element's card, text and image, for a conversation");
  await page.goto(`${origin}/done`);
  await sleep(1200);
  await pointWith("f");
  await sleep(600);
  await clickOn(corner, page.getByRole("button", { name: "Archiver" }).nth(1), 2500);
  const card = await seat.clipboardText();
  shown.set("/card", { type: HTML, body: cardPage(card) });
  await page.goto(`${viewerOrigin}/card`);
  await sleep(4500);
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await filmed.stop();
  await context.close();
  await server.stop(true);
  await viewer.stop(true);
  await rm(profile, { recursive: true, force: true });
  await seat.close();
}
if (failed) {
  console.error(`The run failed; its video is ${filmed.path}.`);
  process.exit(1);
}

const made = await filmed.gif(output);
console.log(
  `Demo: ${output}, ${(made.bytes / 1024).toFixed(0)} KB, ${made.seconds.toFixed(1)} s, from ${filmed.path}${option("--keep") === null ? "" : ` (kept in ${work})`}`,
);
if (option("--keep") === null) {
  await rm(work, { recursive: true, force: true });
}
