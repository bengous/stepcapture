// Records the README's demo GIF: a tester's run on a third-party shop (saucedemo), with native keys and pointer in a
// shown Chromium on a seat (`e2e/seat.ts`), filmed, then captioned and cut to a GIF with ffmpeg (`demo-film.ts`). The
// run follows the recording in the side panel, signs in, adds a backpack to the cart, points at the cart's line to
// write the expected result in the page's card, exports the zip, then opens its `steps.html`, edits it (a step's title,
// a part's title, an arrow and a text on a screenshot), opens its PDF export, and ends on the `steps.md` an agent reads.
// Usage: bun run build && bun scripts/demo.ts [docs/demo.gif] [--seat agentws|x] [--keep FOLDER]
// Needs ffmpeg with libfreetype and fontconfig, Xvfb or agentws, and www.saucedemo.com: a cloud session of this
// repository has them. The film shows the browser at `SCALE`, so that the text reads at the README's width.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type { Locator } from "playwright";

import { exported, recordingOf } from "../e2e/checks.ts";
import { definedEnv, launch, POINTING_BORDER, popupDriver, readExport } from "../e2e/kit.ts";
import { seatFor } from "../e2e/seat.ts";
import { agentPage, type Box, type Film, film, SCALE, WINDOW } from "./demo-film.ts";

const SHOP = "https://www.saucedemo.com/";
const EXPECTED = "Le sac à dos est dans le panier";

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

/** The `steps.md` an agent reads, shown at the end on a page of its own. */
let agentView = "";
const viewer = Bun.serve({
  port: 0,
  fetch: () => new Response(agentView, { headers: { "content-type": "text/html; charset=utf-8" } }),
});

const { context, worker, port, profile } = await launch({
  headless: false,
  viewport: null,
  env: { ...definedEnv(), ...seat.env },
  args: [
    ...seat.args,
    `--window-size=${String(WINDOW.width)},${String(WINDOW.height)}`,
    `--force-device-scale-factor=${String(SCALE)}`,
    "--lang=fr",
    "--no-first-run",
  ],
});
const panel = popupDriver(worker, port, "/popup.html?surface=panel");
const recording = recordingOf(worker);
const page = context.pages()[0] ?? (await context.newPage());

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Where `box`, in CSS pixels of the document at `corner`, is on the screen. */
const onScreen = (corner: Point, box: Box): Box => ({
  x: corner.x + box.x * SCALE,
  y: corner.y + box.y * SCALE,
  width: box.width * SCALE,
  height: box.height * SCALE,
});

/**
 * Where a document's top-left corner is on the screen, in the seat's pixels: the pointer is moved to `probe`, over
 * the document, which `evaluate` runs a script in, and the document says where it felt it, in CSS pixels.
 */
async function originOf(
  evaluate: (expression: string) => Promise<unknown>,
  probe: Point,
): Promise<Point> {
  await evaluate(
    `document.addEventListener("mousemove", (event) => { document.documentElement.dataset.pointer = event.clientX + "," + event.clientY; }), 1`,
  );
  // The document may hear the pointer late, or not at once: only a position heard after the last move counts.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await seat.move(probe.x - 20, probe.y - 20);
    await sleep(150);
    await evaluate("delete document.documentElement.dataset.pointer, 1");
    await seat.move(probe.x, probe.y);
    await sleep(300);
    const heard = await evaluate("document.documentElement.dataset.pointer ?? null");
    if (typeof heard === "string") {
      const [x = 0, y = 0] = heard.split(",").map(Number);
      return { x: probe.x - x * SCALE, y: probe.y - y * SCALE };
    }
  }
  throw new Error("The document never heard the pointer.");
}

/** Moves the pointer to the middle of `box` (CSS pixels of the document at `corner`) as a hand does, and clicks. */
async function clickAt(corner: Point, box: Box, pause = 600): Promise<void> {
  const x = corner.x + (box.x + box.width / 2) * SCALE;
  const y = corner.y + (box.y + box.height / 2) * SCALE;
  await seat.move(x - 50, y - 25);
  await sleep(200);
  await seat.move(x, y);
  await sleep(250);
  await seat.click(x, y);
  await sleep(pause);
}

async function boxOf(locator: Locator): Promise<Box> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error(`${String(locator)} is not on screen.`);
  }
  return box;
}

async function panelBox(selector: string): Promise<Box> {
  const rect = await panel.run(
    `JSON.stringify(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`,
  );
  return JSON.parse(String(rect)) as Box;
}

/** Types as a person does, a character at a time. */
async function typeSlowly(text: string, pause = 45): Promise<void> {
  for (const character of text) {
    await seat.type(character);
    await sleep(pause);
  }
}

const picking = () =>
  page.evaluate(
    (border) =>
      [...document.documentElement.children].some(
        (node) => node instanceof HTMLDivElement && node.style.borderColor === border,
      ),
    POINTING_BORDER,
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

/** Drags on the page from one point to another, the seat's pointer shown at both ends. */
async function dragOn(corner: Point, from: Point, to: Point): Promise<void> {
  await seat.move(corner.x + from.x * SCALE, corner.y + from.y * SCALE);
  await sleep(300);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await seat.move(corner.x + to.x * SCALE, corner.y + to.y * SCALE);
  await sleep(700);
}

let failed = false;
let filmed: Film | null = null;
try {
  await page.goto(SHOP);
  await sleep(1000);
  const shop = await originOf((expression) => page.evaluate(expression), { x: 300, y: 400 });
  // A click beside the form takes the focus from the address bar, before any recording.
  await seat.click(shop.x + 20 * SCALE, shop.y + 300 * SCALE);
  await sleep(300);
  filmed = await film(seat, work);
  const { caption, zoom } = filmed;

  caption("Alt+Shift+S opens Stepcapture in the side panel: name the test, start");
  await sleep(1200);
  await seat.shortcut("s");
  await panel.attach();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if ((await panel.run('document.activeElement?.id ?? ""')) === "name") {
      break;
    }
    await sleep(100);
  }
  // The panel stands at the window's right edge, whatever width the page has yet.
  const side = await originOf((expression) => panel.run(expression), {
    x: shop.x + (WINDOW.width - 150) * SCALE,
    y: 500,
  });
  const panelWidth = Number(await panel.run("window.innerWidth"));
  /** Enlarges the side panel around `middle`, a height in its CSS pixels, so that its text reads in the GIF. */
  const zoomPanel = (middle: number): void => {
    zoom(onScreen(side, { x: 0, y: middle - 1, width: panelWidth, height: 2 }), 1.9);
  };
  zoomPanel(150);
  await typeSlowly("Acheter un sac à dos");
  await sleep(500);
  await seat.press("Return");
  await panel.waitText("#summary", (text) => text.startsWith("En cours"));
  await sleep(1500);
  zoom(null);

  caption("Test by hand: each click, field and page becomes a step, its element framed");
  await clickAt(shop, await boxOf(page.locator("#user-name")), 300);
  await typeSlowly("standard_user", 35);
  await clickAt(shop, await boxOf(page.locator("#password")), 300);
  await typeSlowly("secret_sauce", 35);
  await clickAt(shop, await boxOf(page.locator("#login-button")), 1500);
  await clickAt(shop, await boxOf(page.locator("#add-to-cart-sauce-labs-backpack")), 1300);
  await clickAt(shop, await boxOf(page.locator(".shopping_cart_link")), 600);
  zoomPanel((await panelBox("#steps")).y + 100);
  await recording.settled();
  await sleep(800);
  zoom(null);

  caption("Alt+Shift+E: point at what proves the result, write it in the card");
  await pointWith("e");
  await sleep(500);
  const proof = await boxOf(page.locator(".cart_item .inventory_item_name"));
  zoom(onScreen(shop, { ...proof, y: proof.y + 60 }), 1.8);
  await clickAt(shop, proof, 900);
  const before = await recording.stepCount();
  await typeSlowly(EXPECTED, 40);
  await sleep(500);
  await seat.press("Return");
  await recording.stepsReach(before + 1);
  await sleep(300);
  const last = await panelBox("#steps > li:last-child");
  zoomPanel(last.y + last.height / 2 - 80);
  await sleep(2200);
  zoom(null);

  caption("Terminer, then Valider et exporter: one zip with steps.md, steps.json, steps.html");
  await clickAt(side, await panelBox("#stop"), 1200);
  await panel.waitText("#summary", (text) => text.startsWith("Terminé"));
  const exportBox = await panelBox("#export");
  await seat.move(side.x + (exportBox.x + 20) * SCALE, side.y + (exportBox.y + 10) * SCALE);
  await sleep(400);
  const zip = await readExport(await exported(worker, panel));
  await panel.waitText("#exported", (text) => text.startsWith("Exporté"), 30);
  const said = await panelBox("#exported");
  zoomPanel(said.y + said.height / 2 + 60);
  await sleep(2500);
  zoom(null);
  await seat.shortcut("s");
  await sleep(400);

  caption("steps.html, the report for people: every step, its screenshot framed");
  const folder = join(work, "export");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "steps.html"), zip.entries.get("steps.html") ?? "");
  await page.goto(`file://${folder}/steps.html`);
  await sleep(500);
  const report = await originOf((expression) => page.evaluate(expression), { x: 600, y: 400 });
  const added = page.locator("article.step", { hasText: "Add to cart" }).first();
  await sleep(1500);
  await added.locator("figure.shot").evaluate((node) => {
    node.scrollIntoView({ block: "center", behavior: "smooth" });
  });
  await sleep(2500);

  caption("Modifier: rename a step, title the parts, mark Given / When / Then");
  await clickAt(report, await boxOf(page.locator("[data-action=edit]")), 900);
  await clickAt(report, await boxOf(added.locator(".rename")), 300);
  await typeSlowly("Ajouter le sac au panier", 40);
  await sleep(600);
  const insert = added.locator("xpath=preceding::*[@data-action='section'][1]");
  await clickAt(report, await boxOf(insert), 300);
  await typeSlowly("Achat", 60);
  await sleep(900);

  caption("Draw on a screenshot: an arrow, a frame, a text, or hide an area");
  await clickAt(report, await boxOf(added.locator("[data-tool=arrow]")), 400);
  // The screenshot shows in a box that scrolls: the zoom follows the box, the marks are placed on the image.
  const image = await boxOf(added.locator("figure.shot img"));
  zoom(onScreen(report, await boxOf(added.locator(".picture"))), 1.7);
  const at = (x: number, y: number): Point => ({
    x: image.x + x * image.width,
    y: image.y + y * image.height,
  });
  await dragOn(report, at(0.4, 0.68), at(0.635, 0.59));
  await clickAt(report, await boxOf(added.locator("[data-tool=label]")), 300);
  const label = at(0.09, 0.65);
  await clickAt(report, { ...label, width: 0, height: 0 }, 300);
  await typeSlowly("Le bouton devient Remove", 40);
  await seat.press("Escape");
  await sleep(800);
  zoom(null);
  await clickAt(report, await boxOf(page.locator("[data-action=read]")), 0);
  zoom(onScreen(report, await boxOf(added.locator(".picture"))), 1.7);
  await sleep(1800);
  zoom(null);

  caption("Enregistrer keeps the edits in a new file; Exporter gives Markdown, JSON or a PDF");
  await clickAt(report, await boxOf(page.locator("summary", { hasText: "Exporter" })), 900);
  await clickAt(report, await boxOf(page.locator("[data-export=pdf]")), 3200);
  await seat.press("Escape");
  await sleep(800);

  caption("For the agent: steps.md, each element with its XPaths, context and HTML");
  agentView = agentPage(zip.markdown, "Add to cart");
  await page.goto(`http://127.0.0.1:${String(viewer.port)}/`);
  await sleep(4000);
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await filmed?.stop();
  await context.close();
  await viewer.stop(true);
  await rm(profile, { recursive: true, force: true });
  await seat.close();
}
if (failed || filmed === null) {
  console.error(`The run failed; its video is ${filmed?.path ?? "not made"}.`);
  process.exit(1);
}

const made = await filmed.gif(output);
console.log(
  `Demo: ${output}, ${(made.bytes / 1024).toFixed(0)} KB, ${made.seconds.toFixed(1)} s, from ${filmed.path}${option("--keep") === null ? "" : ` (kept in ${work})`}`,
);
if (option("--keep") === null) {
  await rm(work, { recursive: true, force: true });
}
