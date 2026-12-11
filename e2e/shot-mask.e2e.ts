// The mask reaches the screenshots: with values masked, no field of the page shows its value in a screenshot of the
// export, in Playwright's Chromium with the unpacked extension at twice the pixel density, on the kit's `/masked`
// page: a typed field, a text area, a select, an editable element, a password shown in clear, the page's text that
// repeats the name and the password, a field half scrolled out of a list, a field in a frame of the same origin and
// one in a frame of another, then a frame scaled down, each beside a chip the frame's page made of what was typed in another of its fields, then a field in a dialog over the dimmed page. Recorded masked, not masked, and masked with the page zoomed to 150 %; each time exported through
// the popup, the zip read from disk, and the screenshots of the two last clicks read where each field sits. Without
// the mask the values show, but for the password shown in clear, which is covered either way. Then, on `/masked-drawn`,
// frames drawn at another size than their document (CSS `zoom`, a transform, another origin), a scaled frame scrolled
// out of its list right before a capture, and a frame inside a scaled one whose value the top page repeats. Then, on
// `/masked-turned`, frames mirrored or turned half a turn without changing their drawn size, and one only moved.
// Usage: bun e2e/shot-mask.e2e.ts [page|drawn|turned] (after bun run build). `STEPCAPTURE_SHOTS=<folder>` keeps the screenshots read.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Locator, Page } from "playwright";
import { z } from "zod";

import { SessionSchema } from "../src/export/session.ts";
import { launch, popupDriver, readExport, startApp } from "./kit.ts";
import { coveredIn, inkIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";

const VALUES = {
  nom: "Nom-Secret-4417",
  note: "Note-Secret-0088",
  remark: "Remarque-Secret-55",
  pw: "Pw-Visible-3141",
  inner: "Liste-Secret-9",
  same: "Code-Meme-1234",
  other: "Code-Autre-5678",
  sameTag: "Puce-Meme-2468",
  otherTag: "Puce-Autre-1357",
  scaledTag: "Puce-Reduite-8080",
  reason: "Motif-Secret-77",
};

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

// A part alone, as `scripts/e2e.ts` runs this file: `page` (the `/masked` page), `drawn` (`/masked-drawn`) or
// `turned` (`/masked-turned`).
const part = process.argv[2];
if (part !== undefined && part !== "page" && part !== "drawn" && part !== "turned") {
  throw new Error(`Unknown part ${part}: page, drawn or turned.`);
}
const { server, origin } = startApp();
const { context, worker, port, profile } = await launch({
  headless: true,
  viewport: null,
  args: ["--force-device-scale-factor=2", "--window-size=1280,1100"],
});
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

/** The zip of the export started after download `before`, once complete. */
/**
 * Waits until the recording holds `count` steps: a screenshot is taken some time after its step, and the page must
 * not move on before.
 */
async function stepsReach(count: number): Promise<void> {
  for (let attempt = 0; attempt < 100 && (await stepCount()) < count; attempt += 1) {
    await Bun.sleep(200);
  }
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

/** Where `field` is drawn in the page, cut to the part a scrolling box around it shows. */
async function seen(field: Locator, within?: Locator): Promise<Box | null> {
  const box = await field.boundingBox();
  const frame = within === undefined ? null : await within.boundingBox();
  if (box === null || frame === null) {
    return box;
  }
  const top = Math.max(box.y, frame.y);
  const bottom = Math.min(box.y + box.height, frame.y + frame.height);
  return bottom > top ? { x: box.x, y: top, width: box.width, height: bottom - top } : null;
}

/** Where the page's text draws `value` inside `selector`. */
function textBox(app: Page, selector: string, value: string): Promise<Box | null> {
  return app.evaluate(
    ({ selector: where, value: text }) => {
      const node = document.querySelector(where)?.firstChild;
      const at = node?.textContent?.indexOf(text) ?? -1;
      if (node === null || node === undefined || at < 0) {
        return null;
      }
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      // Taller than the glyphs, so that the 4 px inset of `inkIn` still reads them.
      return { x: x - 4, y: y - 4, width: width + 8, height: height + 8 };
    },
    { selector, value },
  );
}

async function fieldBoxes(app: Page): Promise<Record<string, Box | null>> {
  const same = app.frameLocator("#same");
  const other = app.frameLocator("#other");
  return {
    echo: await textBox(app, "#echo", VALUES.nom),
    debug: await textBox(app, "#debug", VALUES.pw),
    nom: await seen(app.locator("#nom")),
    note: await seen(app.locator("#note")),
    canton: await seen(app.locator("#canton")),
    remark: await seen(app.locator("#remark")),
    pw: await seen(app.locator("#pw")),
    inner: await seen(app.locator("#inner"), app.locator("#scroller")),
    same: await seen(same.locator("#code")),
    other: await seen(other.locator("#code")),
    sameTag: await seen(same.locator("#tags .chip")),
    otherTag: await seen(other.locator("#tags .chip")),
    scaledTag: await seen(app.frameLocator("#scaled").locator("#tags .chip")),
  };
}

/** The band just above the list, where a cover not cut to the list would spill. */
async function aboveList(app: Page): Promise<Box | null> {
  const list = await app.locator("#scroller").boundingBox();
  return list === null ? null : { x: list.x, y: list.y - 14, width: list.width, height: 13 };
}

async function shotData(zipPath: string, shot: string | null | undefined): Promise<string | null> {
  if (shot === null || shot === undefined) {
    return null;
  }
  const data = (await readExport(zipPath)).entries.get(shot);
  return data === undefined
    ? null
    : `data:image/png;base64,${Buffer.from(data).toString("base64")}`;
}

async function record(maskValues: boolean, zoom: number): Promise<void> {
  const how = `${maskValues ? "masked" : "not masked"}${zoom === 1 ? "" : `, zoomed to ${String(zoom * 100)} %`}`;
  const app = await context.newPage();
  await app.goto(`${origin}/masked`);
  await app.frameLocator("#other").locator("#code").waitFor();
  await app.bringToFront();
  await worker.evaluate(
    async ({ url, factor }) => {
      const [tab] = await chrome.tabs.query({ url: `${url}/masked` });
      if (tab?.id !== undefined) {
        await chrome.tabs.setZoom(tab.id, factor);
      }
    },
    { url: origin, factor: zoom },
  );
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = ${String(maskValues)}, 1`);
  await popup.start(`Saisie ${how}`);
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();

  await app.locator("#nom").fill(VALUES.nom);
  await app.locator("#note").fill(VALUES.note);
  await app.locator("#canton").selectOption("Valais");
  await app.locator("#remark").click();
  await app.keyboard.type(VALUES.remark);
  await app.locator("#pw").fill(VALUES.pw);
  await app.locator("#show").click();
  await app.locator("#inner").fill(VALUES.inner);
  // In each frame, a chip the page makes of what is typed on Enter, emptying its field, which no step says: only the
  // frame's own recorder remembers it.
  for (const [frame, tag, code] of [
    ["#same", VALUES.sameTag, VALUES.same],
    ["#other", VALUES.otherTag, VALUES.other],
    // A frame scaled by a transform, whose fields cannot be placed: covered whole when it shows a value.
    ["#scaled", VALUES.scaledTag, null],
  ] as const) {
    await app.frameLocator(frame).locator("#tag").click();
    await app.keyboard.type(tag);
    await app.keyboard.press("Enter");
    if (code !== null) {
      await app.frameLocator(frame).locator("#code").fill(code);
    }
  }
  // The page opens on a step; each field, the remark's click and the button that shows the password made one, the
  // frame of another origin's field not yet: it is left by the next click.
  await stepsReach(9);
  await app.evaluate(() => {
    scrollTo(0, 0);
    const list = document.querySelector("#scroller");
    if (list !== null) {
      list.scrollTop = 70;
    }
  });
  await app.locator("#done").click();
  const boxes = await fieldBoxes(app);
  const band = await aboveList(app);
  await stepsReach(11);
  await settled();
  await app.locator("#open").click();
  await app.locator("#reason").fill(VALUES.reason);
  await app.locator("#ok").click();
  const underDialog = await fieldBoxes(app);
  const reasonBox = await seen(app.locator("#reason"));
  await stepsReach(14);
  await settled();

  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const before = (await lastDownload())?.id;
  await popup.click("#export");
  const zipPath = await exported(before);
  const zip = await readExport(zipPath);
  const steps = ExportedSteps.parse(JSON.parse(zip.json)).steps;
  const clickOn = (name: string): (typeof steps)[number] | undefined =>
    steps.find((step) => step.kind === "click" && step.target?.description.name === name);
  const done = await shotData(zipPath, clickOn("Terminer")?.shot);
  const ok = await shotData(zipPath, clickOn("Valider")?.shot);
  const kept = process.env["STEPCAPTURE_SHOTS"];
  if (kept !== undefined && kept !== "") {
    await mkdir(kept, { recursive: true });
    for (const [label, data] of [
      ["done", done],
      ["dialog", ok],
    ] as const) {
      if (data !== null) {
        const file = `mask-${maskValues ? "on" : "off"}-zoom-${String(zoom * 100)}-${label}.png`;
        await writeFile(join(kept, file), Buffer.from(data.slice(data.indexOf(",") + 1), "base64"));
      }
    }
  }
  check(
    `${how}: the export holds the screenshots of both clicks`,
    done !== null && ok !== null,
    steps.map(({ kind, shot, shotError }) => `${kind} ${shot ?? shotError ?? ""}`).join("\n"),
  );

  const viewport = await app.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const inView = (box: Box | null): box is Box =>
    box !== null && box.y >= 0 && box.y + box.height <= viewport.height && box.width > 8;
  const ink: Record<string, number> = {};
  const cover: Record<string, number> = {};
  for (const [name, box] of Object.entries(boxes)) {
    if (inView(box)) {
      ink[name] = await inkIn(app, done, box);
      cover[name] = await coveredIn(app, done, box);
    }
  }
  // A password is covered either way, in its field and where the page repeats it.
  const shownWithout = maskValues
    ? []
    : Object.keys(ink).filter((name) => name !== "pw" && name !== "debug");
  check(
    `${how}: ${maskValues ? "no value shows, in its field or repeated by the page" : "every value shows, but the password, shown in clear and repeated"} in the screenshot`,
    Object.entries(ink).every(([name, dark]) =>
      shownWithout.includes(name) ? dark > 0 : dark === 0 && (cover[name] ?? 0) > 0,
    ) && Object.keys(ink).length >= (zoom === 1 ? 13 : 4),
    `dark ${JSON.stringify(ink)}, covered ${JSON.stringify(cover)}`,
  );
  check(
    `${how}: a cover stops at the edge of the list its field is scrolled in`,
    (await inkIn(app, done, band)) > 0,
  );
  const dialogInk: Record<string, number> = {};
  for (const [name, box] of Object.entries({ ...underDialog, reason: reasonBox })) {
    if (inView(box)) {
      dialogInk[name] = await inkIn(app, ok, box);
    }
  }
  check(
    `${how}: under the dimmed page and in the dialog, ${maskValues ? "no field shows its value" : "the values show"}`,
    maskValues
      ? Object.values(dialogInk).every((dark) => dark === 0) && dialogInk["reason"] !== undefined
      : (dialogInk["reason"] ?? 0) > 0 && (dialogInk["nom"] ?? 0) > 0,
    JSON.stringify(dialogInk),
  );
  // The name and the password, which the page repeats in its text, are left to the text's own checks (#17).
  const unrepeated = Object.values(VALUES).filter(
    (value) => value !== VALUES.nom && value !== VALUES.pw,
  );
  const leaked = unrepeated.filter(
    (value) => zip.markdown.includes(value) || zip.json.includes(value) || zip.html.includes(value),
  );
  check(
    `${how}: steps.md, steps.json and steps.html ${maskValues ? "hold no value typed" : "hold the values typed"}`,
    maskValues ? leaked.length === 0 : leaked.includes(VALUES.note),
    leaked.join(", "),
  );
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await app.close();
}

const DRAWN_VALUES = {
  zoomed: ["Code-Zoom-2101", "Puce-Zoom-2102"],
  "zoomed-around": ["Code-Autour-2201", "Puce-Autour-2202"],
  grown: ["Code-Agrandi-2301", "Puce-Agrandi-2302"],
  "zoomed-other": ["Code-Ailleurs-2401", "Puce-Ailleurs-2402"],
} as const;
const SHELVED_TAG = "Puce-Rangee-2501";
const SHELVED_PLAIN_TAG = "Puce-Droite-2503";
const SHELF_NOTE = "Note-Rangee-2502";
const NESTED = "Pre-Imbrique-6060";

/** The band of `box` past its first 20 pixels, where a cover of it moved up by a scroll, if not cut to its list, stops. */
function stood(box: Box | null): Box | null {
  return box === null ? null : { x: box.x, y: box.y + 20, width: box.width, height: 40 };
}

/**
 * Where `inner`, in the frame `frame`, is drawn in the page: its box in the frame's document, scaled as the frame is
 * drawn. Playwright places the elements of a frame enlarged by CSS `zoom` at their unzoomed size.
 */
async function drawnBox(app: Page, frame: string, inner: string): Promise<Box | null> {
  const outer = await app.locator(frame).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      x: rect.left,
      y: rect.top,
      scale: rect.width / (element as HTMLElement).offsetWidth,
      left: element.clientLeft + Number.parseFloat(style.paddingLeft),
      top: element.clientTop + Number.parseFloat(style.paddingTop),
    };
  });
  const box = await app
    .frameLocator(frame)
    .locator(inner)
    .evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    });
  return {
    x: outer.x + (outer.left + box.x) * outer.scale,
    y: outer.y + (outer.top + box.y) * outer.scale,
    width: box.width * outer.scale,
    height: box.height * outer.scale,
  };
}

/**
 * Frames drawn at another size than their document's, on the kit's `/masked-drawn` page: each is covered as drawn,
 * whole (#62). A scaled frame scrolled out of its list right before a typed field's capture is covered where it stood
 * before (#65), and the top page's repeat of a value in a frame inside a scaled frame is covered (#65).
 */
async function recordDrawn(maskValues: boolean): Promise<void> {
  const how = `frames drawn at another size, ${maskValues ? "masked" : "not masked"}`;
  const app = await context.newPage();
  await app.goto(`${origin}/masked-drawn`);
  await app.frameLocator("#zoomed-other").locator("#code").waitFor();
  await app.bringToFront();
  // Chrome keeps a zoom per host: the page left zoomed by the run before is set back.
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}/masked-drawn` });
    if (tab?.id !== undefined) {
      await chrome.tabs.setZoom(tab.id, 1);
    }
  }, origin);
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = ${String(maskValues)}, 1`);
  await popup.start(`Cadres ${how}`);
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();
  // Playwright's clicks miss in a frame enlarged by `zoom`: the fields are focused, then typed in.
  for (const [frame, [code, tag]] of Object.entries(DRAWN_VALUES)) {
    await app.frameLocator(`#${frame}`).locator("#code").focus();
    await app.keyboard.type(code);
    await app.frameLocator(`#${frame}`).locator("#tag").focus();
    await app.keyboard.type(tag);
    await app.keyboard.press("Enter");
  }
  for (const [frame, tag] of [
    ["#shelved", SHELVED_TAG],
    ["#shelved-plain", SHELVED_PLAIN_TAG],
  ] as const) {
    await app.frameLocator(frame).locator("#tag").focus();
    await app.keyboard.type(tag);
    await app.keyboard.press("Enter");
  }
  await stepsReach(5);
  await settled();
  // The note's step is sent as Tab leaves it, once the page scrolled the list on the key: the fields it sends and its
  // capture follow the scroll at once, and are measured where the scaled frame stood before it too.
  await app.locator("#shelf-note").click();
  await app.keyboard.type(SHELF_NOTE);
  const shelved = await app.locator("#shelved").boundingBox();
  const shelvedTag = await drawnBox(app, "#shelved", "#tags .chip");
  const plainTag = await drawnBox(app, "#shelved-plain", "#tags .chip");
  await app.keyboard.press("Tab");
  await stepsReach(7);
  await settled();
  await app.evaluate(() => {
    scrollTo(0, 0);
  });
  const boxes: Record<string, Box | null> = { nested: await textBox(app, "#nest-echo", NESTED) };
  for (const frame of Object.keys(DRAWN_VALUES)) {
    boxes[`${frame} code`] = await drawnBox(app, `#${frame}`, "#code");
    boxes[`${frame} chip`] = await drawnBox(app, `#${frame}`, "#tags .chip");
  }
  await app.locator("#done").click();
  await stepsReach(8);
  await settled();

  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const before = (await lastDownload())?.id;
  await popup.click("#export");
  const zipPath = await exported(before);
  const steps = ExportedSteps.parse(JSON.parse((await readExport(zipPath)).json)).steps;
  const done = await shotData(
    zipPath,
    steps.find((step) => step.kind === "click" && step.target?.description.name === "Terminer")
      ?.shot,
  );
  const note = await shotData(
    zipPath,
    steps.find((step) => step.kind === "fill" && step.target?.description.name === "Note")?.shot,
  );
  const kept = process.env["STEPCAPTURE_SHOTS"];
  if (kept !== undefined && kept !== "") {
    await mkdir(kept, { recursive: true });
    for (const [label, data] of [
      ["done", done],
      ["shelf", note],
    ] as const) {
      if (data !== null) {
        const file = `drawn-mask-${maskValues ? "on" : "off"}-${label}.png`;
        await writeFile(join(kept, file), Buffer.from(data.slice(data.indexOf(",") + 1), "base64"));
      }
    }
  }
  const viewport = await app.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const ink: Record<string, number> = {};
  for (const [name, box] of Object.entries(boxes)) {
    // Out of the viewport, a box reads nothing of the image.
    ink[name] =
      box === null || box.y < 0 || box.y + box.height > viewport.height
        ? Number.NaN
        : await inkIn(app, done, box);
  }
  check(
    `${how}: ${maskValues ? "no value shows" : "every value shows"} in a zoomed or enlarged frame, nor where the top page repeats a frame's in a scaled frame`,
    Object.values(ink).every((dark) => (maskValues ? dark === 0 : dark > 0)),
    `dark ${JSON.stringify(ink)}`,
  );
  if (maskValues) {
    // Where each frame stood before the list scrolled, what a frame painted before the scroll shows, past the part
    // where its cover at its new place, if not cut to the list, would reach: the scaled frame covered whole, the
    // other's chip covered where the frame drew it.
    const shelf = {
      covered: await coveredIn(app, note, stood(shelved)),
      ink: await inkIn(app, note, shelvedTag),
      plainCovered: await coveredIn(app, note, plainTag),
      // Inside the chip's padding, where its text is: the cover, drawn on the text's own boxes, has its border there.
      plainInk: await inkIn(
        app,
        note,
        plainTag === null
          ? null
          : {
              x: plainTag.x + 6,
              y: plainTag.y + 2,
              width: plainTag.width - 12,
              height: plainTag.height - 4,
            },
      ),
    };
    check(
      `${how}: a frame scrolled out of its list right before a capture is covered where it stood, scaled or not`,
      shelf.covered > 0 && shelf.ink === 0 && shelf.plainCovered > 0 && shelf.plainInk === 0,
      JSON.stringify(shelf),
    );
  }
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await app.close();
}

const TURNED_VALUES = {
  mirrored: ["Code-Miroir-3101", "Puce-Miroir-3102"],
  turned: ["Code-Demi-3201", "Puce-Demi-3202"],
  "turned-other": ["Code-Renverse-3301", "Puce-Renverse-3302"],
  shadowed: ["Code-Ombre-3501", "Puce-Ombre-3502"],
  slotted: ["Code-Emplacement-3601", "Puce-Emplacement-3602"],
  moved: ["Code-Deplace-3401", "Puce-Deplace-3402"],
} as const;

/**
 * Where `inner`, in the frame `frame`, is drawn in the page when a transform mirrors the frame across (`flipX`) or
 * turns it half a turn (`flipX` and `flipY`) without changing its size: its place in the unturned frame, read from the
 * other side of the frame's drawn box.
 */
async function turnedBox(
  app: Page,
  frame: string,
  inner: string,
  flipX: boolean,
  flipY: boolean,
): Promise<Box | null> {
  const outer = await app.locator(frame).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
      left: element.clientLeft,
      top: element.clientTop,
    };
  });
  const box = await app
    .frameLocator(frame)
    .locator(inner)
    .evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    });
  const left = outer.left + box.x;
  const top = outer.top + box.y;
  return {
    x: flipX ? outer.x + outer.width - left - box.width : outer.x + left,
    y: flipY ? outer.y + outer.height - top - box.height : outer.y + top,
    width: box.width,
    height: box.height,
  };
}

/**
 * Frames a transform mirrors or turns half a turn without changing their drawn size, on the kit's `/masked-turned`
 * page (#95), one of them in a shadow root, one slotted into a shadow root that mirrors its slot: with the mask option each is covered whole, of the same origin or of
 * another; without it, each value
 * shows where the turned frame draws it. A frame only moved by a translation keeps its fields placed one by one: its
 * labels stay readable.
 */
async function recordTurned(maskValues: boolean): Promise<void> {
  const how = `frames turned or mirrored, ${maskValues ? "masked" : "not masked"}`;
  const app = await context.newPage();
  await app.goto(`${origin}/masked-turned`);
  await app.frameLocator("#turned-other").locator("#code").waitFor();
  await app.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = ${String(maskValues)}, 1`);
  await popup.start(`Cadres ${how}`);
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await settled();
  for (const [frame, [code, tag]] of Object.entries(TURNED_VALUES)) {
    await app.frameLocator(`#${frame}`).locator("#code").focus();
    await app.keyboard.type(code);
    await app.frameLocator(`#${frame}`).locator("#tag").focus();
    await app.keyboard.type(tag);
    await app.keyboard.press("Enter");
  }
  await settled();
  await app.evaluate(() => {
    scrollTo(0, 0);
  });
  const turns = {
    mirrored: [true, false],
    turned: [true, true],
    "turned-other": [true, true],
    shadowed: [false, true],
    slotted: [true, false],
  } as const;
  const values: Record<string, Box | null> = {};
  const wholes: Record<string, Box | null> = {};
  for (const [frame, [flipX, flipY]] of Object.entries(turns)) {
    values[`${frame} code`] = await turnedBox(app, `#${frame}`, "#code", flipX, flipY);
    values[`${frame} chip`] = await turnedBox(app, `#${frame}`, "#tags .chip", flipX, flipY);
    wholes[frame] = await app.locator(`#${frame}`).evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    });
  }
  const moved = {
    code: await turnedBox(app, "#moved", "#code", false, false),
    chip: await turnedBox(app, "#moved", "#tags .chip", false, false),
    label: await turnedBox(app, "#moved", "label[for=code]", false, false),
  };
  await app.locator("#done").click();
  await settled();

  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const before = (await lastDownload())?.id;
  await popup.click("#export");
  const zipPath = await exported(before);
  const steps = ExportedSteps.parse(JSON.parse((await readExport(zipPath)).json)).steps;
  const done = await shotData(
    zipPath,
    steps.find((step) => step.kind === "click" && step.target?.description.name === "Terminer")
      ?.shot,
  );
  const kept = process.env["STEPCAPTURE_SHOTS"];
  if (kept !== undefined && kept !== "" && done !== null) {
    await mkdir(kept, { recursive: true });
    await writeFile(
      join(kept, `turned-mask-${maskValues ? "on" : "off"}-done.png`),
      Buffer.from(done.slice(done.indexOf(",") + 1), "base64"),
    );
  }
  const ink: Record<string, number> = {};
  for (const [name, box] of Object.entries(maskValues ? wholes : values)) {
    ink[name] = await inkIn(app, done, box);
  }
  check(
    maskValues
      ? `${how}: each frame mirrored or turned half a turn is covered whole, of the same origin or another`
      : `${how}: each value shows where the turned frame draws it`,
    Object.values(ink).every((dark) => (maskValues ? dark === 0 : dark > 0)),
    `dark ${JSON.stringify(ink)}`,
  );
  const plain = {
    code: await inkIn(app, done, moved.code),
    chip: await inkIn(app, done, moved.chip),
    label: await inkIn(app, done, moved.label),
  };
  check(
    `${how}: a frame moved by a translation has its ${maskValues ? "values covered one by one, its label readable" : "values readable"}`,
    maskValues
      ? plain.code === 0 && plain.chip === 0 && plain.label > 0
      : plain.code > 0 && plain.chip > 0 && plain.label > 0,
    JSON.stringify(plain),
  );
  await popup.click("#clear");
  await popup.waitText("#summary", () => true);
  await app.close();
}

try {
  if (part === undefined || part === "page") {
    await record(true, 1);
    await record(false, 1);
    await record(true, 1.5);
  }
  if (part === undefined || part === "drawn") {
    await recordDrawn(true);
    await recordDrawn(false);
  }
  if (part === undefined || part === "turned") {
    await recordTurned(true);
    await recordTurned(false);
  }
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
