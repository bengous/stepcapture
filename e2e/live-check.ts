import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The tester's flow with native keyboard and mouse in the agentws session, in a shown Chromium: what the headless
// check cannot press (the extension's shortcuts) and what only a real input path exercises. Prints one line per
// behavior, the export to look at (its zip, and the files extracted beside it), and with --record a video of the run.
// Usage: bun run verify:live [-- --record FILE.mp4]
import { $ } from "bun";
import type { Locator } from "playwright";
import { z } from "zod";

import { definedEnv, exportMismatch, launch, popupDriver, readExport, startApp } from "./kit.ts";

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
const recordIndex = process.argv.indexOf("--record");
const recordTo = recordIndex === -1 ? null : (process.argv[recordIndex + 1] ?? null);

const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : ` (${detail})`}`);
  if (!passed) {
    failures.push(name);
  }
}

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);
const key = (...args: string[]) => $`agentws key ${args}`.quiet();
const type = (text: string) => $`agentws type ${text}`.quiet();
const move = (x: number, y: number) => $`agentws move ${Math.round(x)} ${Math.round(y)}`.quiet();
const click = (x: number, y: number) => $`agentws click ${Math.round(x)} ${Math.round(y)}`.quiet();
const shortcut = (letter: string) =>
  key("-M", "alt", "-M", "shift", "-k", letter, "-m", "shift", "-m", "alt");

/** The Wayland socket of the agentws session, started when it is not running. */
async function sessionDisplay(): Promise<string> {
  if (!(await $`agentws status`.text()).includes("sway: running")) {
    await $`agentws up`.quiet();
  }
  const display = /WAYLAND_DISPLAY=(\S+)/u.exec(await $`agentws env`.text())?.[1];
  if (display === undefined) {
    throw new Error("agentws gave no WAYLAND_DISPLAY.");
  }
  return display;
}

/**
 * Grabs the session as JPEG frames until stopped, then joins them into an MP4 at their real pace.
 */
async function startRecording(output: string): Promise<() => Promise<void>> {
  const frames = await mkdtemp(join(tmpdir(), "stepcapture-frames-"));
  const grabber = Bun.spawn(
    [
      "bash",
      "-c",
      'eval "$(agentws env)"; while [ ! -f "$0/stop" ]; do grim -t jpeg -q 80 "$0/$(date +%s%N).jpg"; done',
      frames,
    ],
    { env: process.env },
  );
  return async () => {
    await writeFile(join(frames, "stop"), "");
    await grabber.exited;
    const names = (await readdir(frames)).filter((name) => name.endsWith(".jpg")).toSorted();
    const times = names.map((name) => Number(name.slice(0, -4)) / 1e9);
    const list = names.flatMap((name, index) => {
      const next = times[index + 1];
      const current = times[index] ?? 0;
      return [
        `file '${join(frames, name)}'`,
        `duration ${(next === undefined ? 0.5 : next - current).toFixed(4)}`,
      ];
    });
    await writeFile(join(frames, "list.txt"), `${list.join("\n")}\n`);
    await $`ffmpeg -loglevel error -y -f concat -safe 0 -i ${join(frames, "list.txt")} -vf scale=1600:-2,fps=25,format=yuv420p -c:v libx264 -crf 24 -movflags +faststart ${output}`.quiet();
    await rm(frames, { recursive: true, force: true });
  };
}

const display = await sessionDisplay();
const stopRecording = recordTo === null ? null : await startRecording(recordTo);
const { server, origin } = startApp();
const { context, worker, port, profile, downloads } = await launch({
  headless: false,
  viewport: null,
  env: { ...definedEnv(), WAYLAND_DISPLAY: display, DISPLAY: "" },
  args: ["--ozone-platform=wayland", "--lang=fr", "--no-first-run"],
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
  });
  await move(960, 540);
  await sleep(300);
  const [x = 0, y = 0] = (
    await page.evaluate(() => document.documentElement.getAttribute("data-pointer") ?? "0,0")
  )
    .split(",")
    .map(Number);
  return { x: 960 - x, y: 540 - y };
}

async function clickOn(corner: Point, locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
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
      await key("-k", "Return");
      return;
    }
    await key("-k", "Tab");
    await sleep(250);
  }
  throw new Error(`#${id} never took the focus in the popup.`);
}

const picking = () =>
  page.evaluate(() =>
    [...document.documentElement.children].some(
      (node) => node instanceof HTMLDivElement && node.style.borderColor === "rgb(217, 72, 15)",
    ),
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

try {
  await page.goto(`${origin}/form`);
  await sleep(1500);
  const corner = await pageOrigin();

  await shortcut("s");
  const opened = await popup.attach().then(
    () => true,
    () => false,
  );
  check(
    "Alt+Shift+S opens the popup, the name field focused",
    opened && (await popup.run("document.activeElement?.id")) === "name",
  );
  await type("Créer un employé");
  await key("-k", "Return");
  const started = await popup
    .waitText("#summary", (text) => text.startsWith("Enregistre ·"))
    .catch(() => "");
  check("Enter in the popup starts the recording", started !== "", started);
  await key("-k", "Escape");
  await sleep(1200);

  await clickOn(corner, page.getByLabel("Nom"));
  await type("Dupont");
  await clickOn(corner, page.getByLabel("Canton"));
  await key("-k", "Down");
  await key("-k", "Return");
  await sleep(600);
  await clickOn(corner, page.getByLabel("Actif"));
  await clickOn(
    corner,
    page.frameLocator("iframe").getByRole("button", { name: "Confirmer la validation" }),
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
  page.once("dialog", (dialog) => {
    void sleep(1500).then(() => dialog.accept(NOTE));
  });
  await clickOn(corner, page.locator(".toast"));
  await sleep(3000);

  await shortcut("s");
  await popup.attach();
  await pressInPopup("stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  await pressInPopup("export");
  const exported = await popup
    .waitText("#exported", (text) => text.startsWith("Exporté"))
    .catch(() => "");
  await key("-k", "Escape");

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
      select?.target?.state.value === "Vaud" &&
      tick?.target?.state.checked === true,
  );
  check("the click in the frame names its frame", frameClick?.frameUrl === `${origin}/frame`);
  check("the expected result is in the tester words", steps.at(-1)?.note === NOTE);
  check(
    "the typed field has a unique XPath",
    fill?.target?.xpaths[0]?.matches === 1,
    fill?.target?.xpaths[0]?.xpath,
  );
  const images = [...zip.entries.keys()].filter((name) => name.endsWith(".png"));
  check(
    "every step has its screenshot in the zip, as steps.md cites it",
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
    types = await $`bash -c ${'eval "$(agentws env)"; wl-paste -l'}`.nothrow().text();
  }
  const pasted = await $`bash -c ${'eval "$(agentws env)"; wl-paste -t text/plain'}`
    .nothrow()
    .text();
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
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
