// A step's screenshot shows the recorded tab, never another one. `chrome.tabs.captureVisibleTab` takes whichever tab
// is active in the window as the browser takes the shot, and a click's screenshot waits its turn behind the ones before
// it: a tester who brings another tab to the front meanwhile must not find that tab's pixels in the recording. Two
// pages each of one flat colour, three quick clicks on the recorded one, the service worker's captures held as they
// are taken while the tester goes to the other page: the image stored for each step, its copies in the zip (as taken
// and framed) and the report's are read back, and none may show the other page's colour. A click whose screenshot came
// while the other page showed keeps no image and says why; one held while the tester went there and came back is taken
// again, of the recorded page. The same clicks with the tester staying keep every image, of the recorded page: a fix
// that drops every screenshot fails there.
// Usage: bun run test:e2e other-tab
import type { Page } from "playwright";

import type { Session } from "../src/export/session.ts";
import { checks, exported, recordingOf, until } from "./checks.ts";
import {
  OTHER_COLOUR,
  RECORDED_COLOUR,
  exportMismatch,
  launch,
  popupDriver,
  readExport,
  startApp,
} from "./kit.ts";
import { colourIn } from "./pixels.ts";
import type { Box } from "./pixels.ts";

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { stepsReach, settled } = recordingOf(worker);
const { check, finish } = checks();

// A part of both pages where nothing but their colour is drawn: below the buttons, away from any frame around them.
const PLAIN: Box = { x: 300, y: 300, width: 600, height: 400 };
const PLAIN_PIXELS = (PLAIN.width - 8) * (PLAIN.height - 8);
const STEPS = 4;

/** How many pixels of the plain part of an image have each page's colour; both -1 without an image. */
async function colours(lender: Page, dataUrl: string | null): Promise<[number, number]> {
  return [
    await colourIn(lender, dataUrl, PLAIN, RECORDED_COLOUR),
    await colourIn(lender, dataUrl, PLAIN, OTHER_COLOUR),
  ];
}

const pngUrl = (bytes: Uint8Array | undefined): string | null =>
  bytes === undefined ? null : `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;

/** Every image of the recording, by where it was read, as it is stored, in the zip and in the report. */
async function imagesOf(recorded: Session): Promise<Array<{ where: string; url: string | null }>> {
  const stored = await worker.evaluate(
    (keys) => chrome.storage.local.get(keys) as Promise<Record<string, unknown>>,
    recorded.steps.flatMap(({ shot }) => (shot === null ? [] : [shot])),
  );
  const images = recorded.steps.flatMap(({ shot }, index) =>
    shot === null
      ? []
      : [{ where: `stored step ${String(index + 1)}`, url: stored[shot] as string | null }],
  );
  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const zip = await readExport(await exported(worker, popup));
  const mismatch = exportMismatch(zip);
  check("the export's files agree with each other", mismatch === "", mismatch);
  for (const [name, bytes] of zip.entries) {
    if (name.endsWith(".png")) {
      images.push({ where: `zip ${name}`, url: pngUrl(bytes) });
    }
  }
  for (const [, source] of zip.html.matchAll(/<img\s+src="([^"]*)"/gu)) {
    const url =
      source?.startsWith("data:") === true ? source : pngUrl(zip.entries.get(source ?? ""));
    images.push({ where: `steps.html ${url === source ? "data URL" : (source ?? "")}`, url });
  }
  await popup.click("#clear");
  await until("the recording cleared", () => popup.visible("#start-form"));
  return images;
}

/**
 * Holds every capture the service worker starts from now on, as `chrome.tabs.captureVisibleTab` is called and before
 * the browser takes it, until it is released (`stepcaptureRelease`): the tester's switch then comes while a capture is under way and while
 * the next ones wait their turn, whatever the machine's speed. Released, the held calls reach the browser one at a
 * time, as far apart as it allows (`SHOT_SPACING_MS` in `src/screenshots/shots.ts`), and the browser's own function is
 * put back once the run is over (`stepcaptureUnhold`).
 */
async function holdCaptures(): Promise<void> {
  await worker.evaluate(() => {
    const tabs = chrome.tabs;
    const take = tabs.captureVisibleTab.bind(tabs) as (
      windowId: number,
      options: object,
    ) => Promise<string>;
    const { promise: released, resolve: release } = Promise.withResolvers<void>();
    let calls = 0;
    let lastAt = 0;
    let turns = Promise.resolve();
    Object.assign(globalThis, {
      stepcaptureHeld: () => calls,
      stepcaptureRelease: release,
      stepcaptureUnhold: () => {
        tabs.captureVisibleTab = take as typeof tabs.captureVisibleTab;
      },
    });
    tabs.captureVisibleTab = ((windowId: number, options: object) => {
      calls += 1;
      const turn = turns
        .then(() => released)
        .then(async () => {
          await new Promise((go) => {
            setTimeout(go, Math.max(0, lastAt + 650 - Date.now()));
          });
          lastAt = Date.now();
        });
      turns = turn;
      return turn.then(() => take(windowId, options));
    }) as typeof tabs.captureVisibleTab;
  });
}

/** Calls the page's function `name` that `holdCaptures` left on the service worker's global. */
const inWorker = <T>(name: string): Promise<T> =>
  worker.evaluate((key) => (Reflect.get(globalThis, key) as () => T)(), name);

// Long enough for every click's capture to have started, `SHOT_DELAY_MS` after it (`src/screenshots/shots.ts`), with
// the recorded tab still in front, and short of the turn of the last one.
const QUEUED_MS = 800;

/**
 * How the tester moves while the clicks' captures are under way: `away` brings the other page up while the first
 * click's capture is held and the two others wait their turn, `there and back` brings it up and the recorded page back
 * while the first is held, `staying` stays on the recorded page.
 */
type Moves = "away" | "there and back" | "staying";

/** Records the navigation and three quick clicks on the recorded page, the tester moving as `moves` says. */
async function record(moves: Moves): Promise<{ recorded: Session | null; calls: number }> {
  const recordedPage = await context.newPage();
  await recordedPage.goto(`${origin}/recorded`);
  const other = await context.newPage();
  await other.goto(`${origin}/other`);
  await recordedPage.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = true, 1`);
  await popup.start(moves);
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  await stepsReach(1);
  await settled();
  await holdCaptures();
  for (const name of ["Un", "Deux", "Trois"]) {
    await recordedPage.getByRole("button", { name }).click();
  }
  await until(
    "the first click's capture held",
    async () => (await inWorker<number>("stepcaptureHeld")) >= 1,
  );
  await Bun.sleep(QUEUED_MS);
  if (moves !== "staying") {
    await other.bringToFront();
  }
  if (moves === "there and back") {
    await recordedPage.bringToFront();
  }
  await inWorker("stepcaptureRelease");
  const recorded = await stepsReach(STEPS);
  await settled();
  const calls = await inWorker<number>("stepcaptureHeld");
  await inWorker("stepcaptureUnhold");
  await recordedPage.bringToFront();
  return { recorded, calls };
}

try {
  for (const moves of ["away", "there and back", "staying"] as const) {
    const run = `the tester ${moves === "staying" ? "staying on the recorded tab" : `going to another tab ${moves}`}`;
    const { recorded, calls } = await record(moves);
    const steps = recorded?.steps ?? [];
    check(
      `${run}: the recording holds the navigation and the three clicks`,
      steps.length === STEPS,
      steps.map(({ kind }) => kind).join(", "),
    );
    const lender = context.pages()[0] ?? (await context.newPage());
    const read = await Promise.all(
      (recorded === null ? [] : await imagesOf(recorded)).map(async ({ where, url }) => ({
        where,
        seen: await colours(lender, url),
      })),
    );
    const showingOther = read.filter(({ seen: [, other] }) => other !== 0);
    check(
      `${run}: no image, stored, in the zip or in the report, shows the other tab`,
      read.length > 0 && showingOther.length === 0,
      JSON.stringify(read),
    );
    const notRecorded = read.filter(
      ({ seen: [recordedPixels] }) => recordedPixels < PLAIN_PIXELS / 2,
    );
    check(
      `${run}: every image kept shows the recorded page`,
      read.length > 0 && notRecorded.length === 0,
      JSON.stringify(notRecorded),
    );
    const lost = steps.flatMap(({ shotError }, index) =>
      shotError === null ? [] : [`step ${String(index + 1)}: ${shotError}`],
    );
    if (moves === "away") {
      check(
        `${run}: the navigation, taken before, keeps its screenshot`,
        steps[0]?.shot !== null,
        lost.join("; "),
      );
      check(
        `${run}: each click, captured while the other tab showed, keeps no image and says the tab was not shown`,
        lost.length === STEPS - 1 &&
          lost.every((line) => line.endsWith(": the recorded tab was not the visible one")),
        lost.join("; "),
      );
    } else {
      check(
        `${run}: every step keeps its screenshot`,
        lost.length === 0 && steps.every(({ shot }) => shot !== null),
        lost.join("; "),
      );
    }
    if (moves === "there and back") {
      // The browser told of the tabs brought up while a capture was held: it was taken once more.
      check(
        `${run}: a click's capture, held as the tester went and came back, was taken again`,
        calls > STEPS - 1,
        `${String(calls)} captures for ${String(STEPS - 1)} clicks`,
      );
    }
  }
} finally {
  await context.close();
  await server.stop(true);
}

finish();
