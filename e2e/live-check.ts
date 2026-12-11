import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The tester's flow with native keyboard and mouse in a shown Chromium: what the headless check cannot press (the
// extension's shortcuts) and what only a real input path exercises. It runs on a seat (`e2e/seat.ts`): the agentws
// session where `agentws` is installed, else a virtual X screen, as in a cloud session. Prints one line per
// behavior, the export to look at (its zip, and the files extracted beside it), and with --record a video of the run.
// Usage: bun run verify:live [-- --seat agentws|x] [--record FILE.mp4]
import type { Locator } from "playwright";
import { z } from "zod";

import {
  browserVersion,
  definedEnv,
  exportMismatch,
  expectCardOpen,
  launch,
  POINTING_BORDER,
  popupDriver,
  readExport,
  startApp,
  VALIDATION_FRAME,
} from "./kit.ts";
import { seatFor } from "./seat.ts";

const Exported = z.object({
  steps: z.array(
    z.object({
      kind: z.string(),
      note: z.string(),
      frameUrl: z.string().nullable(),
      shot: z.string().nullable(),
      target: z
        .object({
          state: z.object({ value: z.string().nullable(), checked: z.boolean().nullable() }),
          xpaths: z.array(z.object({ xpath: z.string(), matches: z.number() })),
        })
        .nullable(),
    }),
  ),
});

interface Point {
  readonly x: number;
  readonly y: number;
}

const EXPECTED_KINDS = "navigate fill select check click click navigate expect";
const NOTE = "Un message confirme la création";
function option(name: string): string | null {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : (process.argv[index + 1] ?? null);
}

const recordTo = option("--record");

const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : ` (${detail})`}`);
  if (!passed) {
    failures.push(name);
  }
}

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

const seat = await seatFor(option("--seat"));
console.log(`Seat: ${seat.name}`);
console.log(`Browser: ${await browserVersion()}`);
const { shortcut, type, move, click } = seat;
const stopRecording = recordTo === null ? null : await seat.record(recordTo);
const { server, origin } = startApp();
const { context, worker, port, profile, downloads } = await launch({
  headless: false,
  viewport: null,
  env: { ...definedEnv(), ...seat.env },
  args: [...seat.args, "--lang=fr", "--no-first-run"],
});
const popup = popupDriver(worker, port);
const page = context.pages()[0] ?? (await context.newPage());

/** Screen position of the page's top-left corner, read by moving the session pointer over the page. */
async function pageOrigin(): Promise<Point> {
  await page.evaluate(() => {
    document.addEventListener("mousemove", (event) => {
      document.documentElement.setAttribute(
        "data-pointer",
        `${String(event.clientX)},${String(event.clientY)}`,
      );
    });
    document.addEventListener(
      "mousedown",
      (event) => {
        const target = event.target instanceof Element ? event.target.tagName.toLowerCase() : "?";
        document.documentElement.dataset["presses"] =
          `${document.documentElement.dataset["presses"] ?? ""} ${target}@${String(event.clientX)},${String(event.clientY)}`;
      },
      true,
    );
  });
  // A move to where the pointer already is sends no event, and Xvfb starts it at the screen's centre: the pointer
  // goes elsewhere first, and the page must have heard it, else every click would miss it (issue #37).
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await move(400 + (attempt % 5) * 50, 300);
    await sleep(150);
    await page.evaluate(() => document.documentElement.removeAttribute("data-pointer"));
    await move(960, 540);
    await sleep(300);
    const heard = await page.evaluate(() => document.documentElement.getAttribute("data-pointer"));
    if (heard !== null) {
      if (attempt > 0) {
        console.log(`The page heard the pointer at attempt ${String(attempt + 1)}.`);
      }
      const [x = 0, y = 0] = heard.split(",").map(Number);
      return { x: 960 - x, y: 540 - y };
    }
  }
  dumpScreen();
  throw new Error(`The page never heard the pointer move: ${await whereThePageIs()}`);
}

/**
 * The X screen as a small JPEG, in base64 between two marker lines of the output: a session reads a CI log but cannot
 * download the CI's video. Decode it with
 * `sed 's/^[^ ]* //' LOG | awk '/^SCREEN-BEGIN/{f=1;next}/^SCREEN-END/{f=0}f' | base64 -d > screen.jpg` (the CI
 * starts each line with a time).
 */
function dumpScreen(): void {
  const display = seat.env["DISPLAY"];
  if (seat.name !== "x" || display === undefined) {
    return;
  }
  const shot =
    Bun.which("ffmpeg") === null
      ? null
      : Bun.spawnSync([
          "ffmpeg",
          "-loglevel",
          "error",
          "-f",
          "x11grab",
          "-video_size",
          "1920x1080",
          "-i",
          display,
          "-frames:v",
          "1",
          "-vf",
          "scale=960:-2",
          "-q:v",
          "6",
          "-f",
          "mjpeg",
          "-",
        ]);
  if (shot !== null) {
    console.log(`SCREEN-BEGIN\n${Buffer.from(shot.stdout).toString("base64")}\nSCREEN-END`);
  }
}

/** Where the page stood when an element was not found: its address, its focus, its frames (issue #37). */
async function whereThePageIs(): Promise<string> {
  const focus = await page
    .evaluate(() => {
      const active = document.activeElement;
      const open = (() => {
        try {
          return document.querySelectorAll("select:open").length;
        } catch {
          return -1;
        }
      })();
      const where = active === null ? "none" : `${active.tagName.toLowerCase()}#${active.id}`;
      return `${where}, page focused ${String(document.hasFocus())}, presses heard${document.documentElement.dataset["presses"] ?? " none"}, ${String(document.querySelectorAll("label").length)} labels, ${String(open)} select open, ready ${document.readyState}`;
    })
    .catch((error: unknown) => `unreadable (${String(error)})`);
  const frames = await Promise.all(
    page.frames().map(async (frame) => {
      const element = await frame.frameElement().catch(() => null);
      const markup =
        element === null
          ? "top"
          : await element
              .evaluate(
                (node) =>
                  `${(node as Element).outerHTML.slice(0, 300)} in <${node.parentElement?.tagName ?? "?"}>`,
              )
              .catch((error: unknown) => `unreadable (${String(error)})`);
      return `\n  ${frame.url() || "(no address)"} name "${frame.name()}" ${markup}`;
    }),
  );
  const shown = await page
    .evaluate(
      () =>
        `lang ${navigator.language}, html class "${document.documentElement.className}", labels ${[...document.querySelectorAll("label")].map((label) => JSON.stringify(label.textContent)).join(" ")}`,
    )
    .catch((error: unknown) => `unreadable (${String(error)})`);
  return `page ${page.url()}, focus ${focus}, ${shown}, frames${frames.join("")}`;
}

async function clickOn(corner: Point, locator: Locator): Promise<void> {
  const box = await locator.boundingBox({ timeout: 15_000 }).catch(async (error: unknown) => {
    dumpScreen();
    throw new Error(`${String(locator)} was not found: ${await whereThePageIs()}`, {
      cause: error,
    });
  });
  if (box === null) {
    throw new Error(`${String(locator)} is not on screen.`);
  }
  await move(corner.x + box.x + box.width / 2, corner.y + box.y + box.height / 2);
  await sleep(300);
  await click(corner.x + box.x + box.width / 2, corner.y + box.y + box.height / 2);
  await sleep(500);
}

async function pressInPopup(id: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if ((await popup.run('document.activeElement?.id ?? ""')) === id) {
      await seat.press("Return");
      return;
    }
    await seat.press("Tab");
    await sleep(250);
  }
  throw new Error(`#${id} never took the focus in the popup.`);
}

const picking = () =>
  page.evaluate(
    (border) =>
      [...document.documentElement.children].some(
        (node) => node instanceof HTMLDivElement && node.style.borderColor === border,
      ),
    POINTING_BORDER,
  );

async function exportedZip() {
  const root = join(downloads, "stepcapture");
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const zips = (await readdir(root).catch((): string[] => [])).filter((name) =>
      name.endsWith(".zip"),
    );
    const [zip] = zips;
    if (zip !== undefined) {
      return { path: join(root, zip), count: zips.length };
    }
    await sleep(200);
  }
  throw new Error("No export reached the downloads folder.");
}

/** Whether a page of the extension whose address ends with `file` is open, within a few seconds. */
async function extensionPageOpen(file: string): Promise<boolean> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await fetch(`http://127.0.0.1:${String(port)}/json/list`);
    const targets = z.array(z.object({ url: z.string() })).parse(await response.json());
    if (targets.some(({ url }) => url.endsWith(file))) {
      return true;
    }
    await sleep(100);
  }
  return false;
}

try {
  await page.goto(`${origin}/form`);
  await sleep(1500);
  // As the settings come, the toolbar icon and its shortcut open the side panel; the checks after press the popup's
  // keys, with the popup chosen in the settings as a tester chooses it.
  await shortcut("s");
  check(
    "Alt+Shift+S opens the side panel, with the settings as they come",
    await extensionPageOpen("/popup.html?surface=panel"),
  );
  await worker.evaluate(async () => {
    await chrome.storage.local.set({
      settings: {
        folder: "stepcapture",
        maskByDefault: false,
        imageFormat: "png",
        surface: "popup",
      },
    });
    for (let attempt = 0; attempt < 50 && (await chrome.action.getPopup({})) === ""; attempt += 1) {
      await new Promise((resolve) => {
        setTimeout(resolve, 100);
      });
    }
  });
  const corner = await pageOrigin();
  console.log(`Page corner on the screen: ${String(corner.x)},${String(corner.y)}`);

  await shortcut("s");
  const opened = await popup.attach().then(
    () => true,
    () => false,
  );
  // The popup focuses the field once it has read the recording's state, a moment after its document is complete.
  let focused = "";
  for (let attempt = 0; attempt < 20 && focused !== "name"; attempt += 1) {
    await sleep(100);
    focused = opened ? String(await popup.run('document.activeElement?.id ?? ""')) : "no popup";
  }
  check("Alt+Shift+S opens the popup, the name field focused", focused === "name", focused);
  await type("Créer un employé");
  await seat.press("Return");
  const started = await popup
    .waitText("#summary", (text) => text.startsWith("En cours ·"))
    .catch(() => "");
  check("Enter in the popup starts the recording", started !== "", started);
  await seat.press("Escape");
  await sleep(1200);
  // Printed in every run, not only on a failure: a frame the page does not create has been seen on it (issue #27).
  console.log(`Form page once recording: ${await whereThePageIs()}`);

  await clickOn(corner, page.getByLabel("Nom"));
  await type("Dupont");
  await clickOn(corner, page.getByLabel("Canton"));
  await seat.press("Down");
  await seat.press("Return");
  await sleep(600);
  await clickOn(corner, page.getByLabel("Actif"));
  await clickOn(
    corner,
    page.frameLocator(VALIDATION_FRAME).getByRole("button", { name: "Confirmer la validation" }),
  );
  await sleep(800);
  await clickOn(corner, page.locator('form[action="/done"] button[type=submit]'));
  await page.waitForURL(`${origin}/done`);
  await sleep(1500);

  let presses = 0;
  while (presses < 3 && !(await picking())) {
    await shortcut("e");
    presses += 1;
    await sleep(800);
  }
  check("Alt+Shift+E starts pointing", await picking(), `${String(presses)} press(es)`);
  await clickOn(corner, page.locator(".toast"));
  // The card asking the expected result takes the keyboard as it opens: native keys write the note and add it.
  await sleep(800);
  check("the card asking the expected result opens", await expectCardOpen(page));
  await type(NOTE);
  await seat.press("Return");
  await sleep(2000);

  await shortcut("s");
  await popup.attach();
  await pressInPopup("stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  await pressInPopup("export");
  const exported = await popup
    .waitText("#exported", (text) => text.startsWith("Exporté"))
    .catch(() => "");
  await seat.press("Escape");

  const written = await exportedZip();
  check(
    "the popup reports the export as the one zip written, by its path",
    exported === `Exporté : ${written.path}` && written.count === 1,
    exported,
  );
  const zip = await readExport(written.path);
  const { steps } = Exported.parse(JSON.parse(zip.json));
  const kinds = steps.map(({ kind }) => kind).join(" ");
  check("native input records each action once, in order", kinds === EXPECTED_KINDS, kinds);
  const [, fill, select, tick, frameClick] = steps;
  check(
    "typed, selected and ticked values are kept",
    fill?.target?.state.value === "Dupont" &&
      select?.target?.state.value === "Valais" &&
      tick?.target?.state.checked === true,
  );
  check("the click in the frame names its frame", frameClick?.frameUrl === `${origin}/frame`);
  check("the expected result is in the tester words", steps.at(-1)?.note === NOTE);
  check(
    "the typed field has a unique XPath",
    fill?.target?.xpaths[0]?.matches === 1,
    fill?.target?.xpaths[0]?.xpath,
  );
  const images = [...zip.entries.keys()].filter(
    (name) => name.endsWith(".png") && !name.endsWith("-framed.png"),
  );
  check(
    "every step has its screenshot in the zip, as steps.md cites it, its framed copy beside it",
    images.length === steps.length &&
      steps.every(({ shot }) => shot !== null) &&
      exportMismatch(zip) === "",
    `${String(images.length)} images ${exportMismatch(zip)}`,
  );

  await page.goto(`${origin}/done`);
  await sleep(1500);
  let copyPresses = 0;
  while (copyPresses < 3 && !(await picking())) {
    await shortcut("f");
    copyPresses += 1;
    await sleep(800);
  }
  check(
    "Alt+Shift+F starts pointing",
    await picking(),
    `${String(copyPresses)} press(es), ${JSON.stringify(await worker.evaluate(() => chrome.commands.getAll()))}`,
  );
  await clickOn(corner, page.getByRole("button", { name: "Archiver" }).nth(1));
  let types = "";
  for (let attempt = 0; attempt < 30 && !types.includes("image/png"); attempt += 1) {
    await sleep(200);
    types = await seat.clipboardTypes();
  }
  const pasted = await seat.clipboardText();
  check(
    "the system clipboard holds the card as text and as an image",
    types.includes("image/png") && types.includes("text/plain"),
    types.split("\n").join(" "),
  );
  check(
    "the pasted text is the card of the clicked cell's button, in its table row",
    pasted.startsWith('## Element: button "Archiver"') &&
      pasted.includes('- in table "Dossiers en cours", row 2 of 3, column "Actions"'),
    pasted.split("\n").slice(0, 6).join(" | "),
  );

  const icon = () =>
    worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return {
        badge: await chrome.action.getBadgeText({ tabId: tab?.id }),
        title: await chrome.action.getTitle({ tabId: tab?.id }),
      };
    });
  const warnedAfter = async (letter: string): Promise<{ badge: string; title: string }> => {
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await chrome.action.setBadgeText({ tabId: tab?.id, text: "" });
    });
    let shown = await icon();
    for (let press = 0; press < 3 && shown.badge !== "!"; press += 1) {
      await shortcut(letter);
      for (let read = 0; read < 10 && shown.badge !== "!"; read += 1) {
        await sleep(200);
        shown = await icon();
      }
    }
    return shown;
  };

  const noRecording = await warnedAfter("e");
  check(
    "Alt+Shift+E with no recording says so on the icon",
    noRecording.badge === "!" && noRecording.title.includes("aucun enregistrement"),
    noRecording.title,
  );

  await page.goto("about:blank");
  await sleep(500);
  const unreachable = await warnedAfter("f");
  check(
    "Alt+Shift+F on a page without the recorder says so on the icon",
    unreachable.badge === "!" && unreachable.title.includes("n'accepte pas"),
    unreachable.title,
  );

  const kept = await mkdtemp(join(tmpdir(), "stepcapture-live-export-"));
  await mkdir(join(kept, "export"), { recursive: true });
  await rename(written.path, join(kept, "export.zip"));
  for (const [name, data] of zip.entries) {
    await writeFile(join(kept, "export", name), data);
  }
  console.log(
    `\nExport to look at: ${join(kept, "export.zip")}, extracted in ${join(kept, "export")}`,
  );
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
  if (stopRecording !== null && recordTo !== null) {
    await stopRecording();
    console.log(`Video: ${recordTo}`);
  }
  await seat.close();
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
