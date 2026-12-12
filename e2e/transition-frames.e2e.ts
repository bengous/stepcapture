// Steps whose screenshots are taken during one view transition share the one screenshot taken once it ends
// (`pastTransition` in `src/screenshots/shots.ts`), and each frames its own element on it. On the kit's
// `/shared-transition` page, a click starts a transition of the whole page, then two fields far apart are filled and
// left while it runs: the three steps' images in the zip are the same bytes, and each step's `highlight` in
// `steps.json` is where its own element stands on the page. In Playwright's Chromium with the unpacked extension.
// Usage: bun run test:e2e transition-frames
import type { Rect } from "../src/messages.ts";
import { checks, recordingOf, stoppedExport } from "./checks.ts";
import { exportMismatch, launch, popupDriver, startApp } from "./kit.ts";

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { stepsReach, settled } = recordingOf(worker);
const { check, finish } = checks();
const ELEMENTS = ["#go", "#nom", "#ville"] as const;

/** Whether a framed box stands where the element does, to a pixel. */
const near = (box: Rect | null | undefined, element: Rect | undefined): boolean =>
  box !== null &&
  box !== undefined &&
  element !== undefined &&
  Math.abs(box.left - element.left) < 2 &&
  Math.abs(box.top - element.top) < 2;

try {
  const app = await context.newPage();
  await app.goto(`${origin}/shared-transition`);
  await app.bringToFront();
  await popup.open();
  await popup.start("Transition partagée");
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  await stepsReach(1);
  await settled();

  // Quick enough for the three captures to be taken while the transition runs.
  await app.click("#go");
  await app.locator("#nom").focus();
  await app.keyboard.insertText("Alice");
  await app.keyboard.press("Tab");
  await app.keyboard.insertText("Lyon");
  await app.keyboard.press("Tab");
  const steps = (await stepsReach(ELEMENTS.length + 1))?.steps.slice(1) ?? [];
  await settled();
  check(
    "the click and the two fields are steps, each with its screenshot",
    steps.length === ELEMENTS.length && steps.every(({ shot }) => shot !== null),
    steps.map(({ kind, shotError }) => `${kind} ${String(shotError)}`).join("; "),
  );

  const boxes = await app.evaluate(
    (selectors) =>
      selectors.map((selector) => {
        const { left, top, width, height } = document
          .querySelector(selector)
          ?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 };
        return { left, top, width, height };
      }),
    [...ELEMENTS],
  );

  const zip = await stoppedExport(worker, popup);
  const mismatch = exportMismatch(zip);
  check("the export's files agree with each other", mismatch === "", mismatch);
  const images = ["step-02.png", "step-03.png", "step-04.png"].map((name) =>
    Buffer.from(zip.entries.get(name) ?? new Uint8Array()).toString("base64"),
  );
  check(
    "the three steps share the one screenshot taken once the transition ended",
    images[0] !== "" && images.every((image) => image === images[0]),
    images.map((image) => String(image.length)).join(", "),
  );
  check(
    "each step frames its own element on it, the button and each field",
    steps.length === ELEMENTS.length &&
      steps.every(({ highlight }, index) => near(highlight?.box, boxes[index])),
    JSON.stringify({ framed: steps.map(({ highlight }) => highlight?.box ?? null), boxes }),
  );
} finally {
  await context.close();
  await server.stop(true);
}

finish();
