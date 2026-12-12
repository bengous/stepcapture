// What the tester was doing as a recording ends stays with it: a field typed in and still focused as Terminer is pressed
// (the widget's Terminer leaves it focused) is that recording's last step, and nothing of it reaches the recording
// started next, nor the same one resumed, even once the field is left after the end. Terminer and Reprendre are
// pressed from the widget, the side panel and the popup; the field is left before the end, or after it; the field
// is in the page or in a frame of either origin; the page freezes past the end's wait. On the kit's
// form, in Playwright's Chromium with the unpacked extension. Usage: bun e2e/recording-end.e2e.ts (after bun run build).
import { stateLine } from "../src/pages/step-line.ts";
import { checks, recordingOf, until } from "./checks.ts";
import { launch, popupDriver, startApp } from "./kit.ts";
import { clickPart, partText, storeOf } from "./widget-kit.ts";

type Where = "widget" | "panel" | "popup";
/** Whether the tester leaves the field before pressing Terminer, or after. */
type Left = "before" | "after";
/** What follows the end: a new recording, or the same one resumed. */
type Next = "start" | "resume";

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { check, finish } = checks();
const { session, stepCount } = recordingOf(worker);
const { chooseSurface } = storeOf(worker);

const app = await context.newPage();
const cdp = await context.newCDPSession(app);
const panel = await context.newPage();
await panel.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html?surface=panel`);

const TYPED = "auditA";
const FIELD = "#mat-input-3";

/** Opens the popup afresh: bringing the page to the front closes one still open, which could not be opened again. */
async function openPopup(): Promise<void> {
  await app.bringToFront();
  await popup.open();
}

const isRecording = async (): Promise<boolean> => (await session())?.recording === true;

/** Presses Terminer or Reprendre where the tester follows the recording. */
async function press(where: Where, act: "stop" | "resume"): Promise<void> {
  if (where === "widget") {
    // The widget draws each step once stored, which moves its buttons: it is pressed once it shows the last one.
    const now = await session();
    const shown = stateLine(now?.recording === true, now?.steps.length ?? 0);
    const ready = await until("the widget to show the last step", async () => {
      return (await partText(cdp, "class", "status")) === shown;
    });
    if (!ready) {
      throw new Error(`The widget never showed "${shown}" to be pressed.`);
    }
    await clickPart(app, cdp, "data-act", act);
  } else if (where === "panel") {
    await panel.click(`#${act}`);
  } else {
    await openPopup();
    await popup.click(`#${act}`);
  }
  await until(`the recording to ${act}`, async () => (await isRecording()) === (act === "resume"));
}

/** Starts a recording from the popup, the one the widget mode starts from too, on a fresh form. */
async function startOnForm(name: string): Promise<void> {
  await openPopup();
  await popup.start(name);
  await until("the first step", async () => (await stepCount()) >= 1);
}

/** Ends the recording from the popup when it still runs, and clears it. */
async function cleared(): Promise<void> {
  await openPopup();
  if (await isRecording()) {
    await popup.click("#stop");
  }
  await popup.click("#clear");
  await until("the recording cleared", async () => (await session()) === null);
}

/** Starts a recording with the widget on a fresh form, and types `text` in its field. */
async function typedInA(text: string): Promise<void> {
  await chooseSurface("widget");
  await app.goto(`${origin}/form`);
  await startOnForm("A");
  await app.locator(FIELD).click();
  await app.keyboard.type(text);
}

/** Ticks the form's box: the one gesture after the end. */
async function tick(): Promise<void> {
  const before = await stepCount();
  await app.locator('input[name="actif"]').click();
  await until("the box's step", async () => (await stepCount()) > before);
  // A step of the field left before, which this gesture would write first, has had time to come.
  await Bun.sleep(800);
}

type Steps = NonNullable<Awaited<ReturnType<typeof session>>>["steps"];

/**
 * The steps of the recording named `name`, its last one of kind `last` when one is given (the gesture a check makes
 * after the end, its witness); `null` when the stored recording is another, or its witness is not its last step: a
 * check that reads none of the steps it expects then fails rather than pass on an empty list.
 */
async function stepsOf(name: string, last?: string): Promise<Steps | null> {
  const now = await session();
  return now?.name === name && (last === undefined || now.steps.at(-1)?.kind === last)
    ? now.steps
    : null;
}

const kinds = (steps: Steps | null): string =>
  steps?.map(({ kind }) => kind).join(" → ") ?? "not that recording, or not its witness last";

const fills = (steps: readonly { kind: string }[]): number =>
  steps.filter(({ kind }) => kind === "fill").length;

async function scenario(where: Where, left: Left, next: Next): Promise<void> {
  const label = `${where}, field left ${left} Terminer, then ${next === "start" ? "Démarrer" : "Reprendre"}`;
  await chooseSurface(where);
  await app.goto(`${origin}/form`);
  await startOnForm("A");
  await app.locator(FIELD).click();
  await app.keyboard.type(TYPED);
  if (left === "before") {
    await app.keyboard.press("Tab");
    await until("the field's step", async () => fills((await session())?.steps ?? []) > 0);
  }
  await press(where, "stop");
  if (left === "after") {
    await app.keyboard.press("Tab");
    await Bun.sleep(500);
  }
  const ended = await stepsOf("A");
  check(
    `${label}: the ended recording has the field's step, once`,
    ended !== null && fills(ended) === 1 && JSON.stringify(ended).includes(TYPED),
    kinds(ended),
  );
  if (next === "start") {
    await openPopup();
    await popup.click("#clear");
    await until("the recording cleared", async () => (await session()) === null);
    await startOnForm("B");
  } else {
    await press(where, "resume");
  }
  await tick();
  const steps = await stepsOf(next === "start" ? "B" : "A", "check");
  const after = next === "start" ? steps : (steps?.slice(ended?.length ?? 0) ?? null);
  check(
    `${label}: no gesture of the ended recording comes after it`,
    after !== null &&
      after.length > 0 &&
      fills(after) === 0 &&
      !JSON.stringify(after).includes(TYPED),
    kinds(after),
  );
  await cleared();
}

// A field typed in and put back as it was, still focused at Terminer: the end writes nothing, as leaving it would not
// (the browser sends no `change`), nor does a chip input the page emptied.
await typedInA("x");
await app.keyboard.press("Backspace");
const beforeEnd = await stepCount();
await press("widget", "stop");
const putBack = await stepsOf("A");
check(
  "a field typed in and put back as it was at Terminer: the end writes no step for it",
  putBack !== null && putBack.length === beforeEnd && fills(putBack) === 0,
  kinds(putBack),
);
await cleared();

// Typing done outside a recording is no step of a later one, even when the field is left in it: typed after Terminer,
// then Effacer and Démarrer; typed in another tab, then Démarrer there.
await typedInA(TYPED);
await press("widget", "stop");
await app.keyboard.type("late");
await cleared();
await startOnForm("B");
await tick();
const late = await stepsOf("B", "check");
check(
  "typed after Terminer, the field left in the next recording: no step of it there",
  late !== null && fills(late) === 0 && !JSON.stringify(late).includes("late"),
  kinds(late),
);
await cleared();
const other = await context.newPage();
await other.goto(`${origin}/form`);
await other.locator(FIELD).click();
await other.keyboard.type(TYPED);
await other.bringToFront();
await popup.open();
await popup.start("B");
await until("the first step", async () => (await stepCount()) >= 1);
await other.locator('input[name="actif"]').click();
await until("the box's step", async () => (await stepCount()) >= 2);
await Bun.sleep(800);
const before = await stepsOf("B", "check");
check(
  "typed in another tab before Démarrer there, the field left in the recording: no step of it",
  before !== null && fills(before) === 0 && !JSON.stringify(before).includes(TYPED),
  kinds(before),
);
await popup.open();
await popup.click("#stop");
await popup.click("#clear");
await until("the recording cleared", async () => (await session()) === null);
await other.close();

/** A field typed in a frame of the page (`#same`, of its origin; `#other`, of another), then the widget's Terminer. */
async function inFrame(frame: "#same" | "#other"): Promise<void> {
  const label = `a field in the ${frame === "#same" ? "same-origin" : "cross-origin"} frame`;
  await chooseSurface("widget");
  await app.goto(`${origin}/masked`);
  await startOnForm("A");
  await app.frameLocator(frame).locator("#code").click();
  await app.keyboard.type(TYPED);
  await press("widget", "stop");
  await app.keyboard.press("Tab");
  await Bun.sleep(500);
  const ended = await stepsOf("A");
  check(
    `${label}, left after Terminer: the ended recording has the field's step, once`,
    ended !== null && fills(ended) === 1 && JSON.stringify(ended).includes(TYPED),
    kinds(ended),
  );
  await cleared();
  await startOnForm("B");
  await app.locator("#done").click();
  await until("the button's step", async () => (await stepCount()) >= 2);
  await Bun.sleep(800);
  const next = await stepsOf("B", "click");
  check(
    `${label}, left after Terminer: no gesture of the ended recording comes after it`,
    next !== null && fills(next) === 0 && !JSON.stringify(next).includes(TYPED),
    kinds(next),
  );
  await cleared();
}

await inFrame("#same");
await inFrame("#other");

// A page frozen as Terminer is pressed, longer than the end waits for it: the recording ends all the same, Effacer
// then Démarrer follow at once, and the field's step the page sends once it thaws is not the next recording's.
const FROZEN_MS = 9000;
await chooseSurface("panel");
await app.goto(`${origin}/form`);
await startOnForm("A");
const frozenFrom = await session();
await app.locator(FIELD).click();
await app.keyboard.type(TYPED);
await app.evaluate((ms) => {
  setTimeout(() => {
    const thaws = Date.now() + ms;
    while (Date.now() < thaws) {
      // The page's thread is busy: it hears no message until it thaws.
    }
  }, 50);
}, FROZEN_MS);
await Bun.sleep(300);
const frozenAt = Date.now();
await panel.click("#stop");
await until("the recording to stop", async () => !(await isRecording()), 120);
const endedIn = Date.now() - frozenAt;
check(
  "a page frozen as Terminer is pressed: the recording ends before it thaws",
  endedIn < FROZEN_MS - 1000,
  `${String(endedIn)} ms after Terminer`,
);
await panel.click("#clear");
await panel.click("#clear");
await until("the recording cleared", async () => (await session()) === null);
await panel.evaluate(() => {
  const name = document.querySelector("#name");
  const form = document.querySelector("#start-form");
  if (name instanceof HTMLInputElement && form instanceof HTMLFormElement) {
    name.value = "B";
    form.requestSubmit();
  }
});
check(
  "a page frozen as Terminer is pressed: the next recording starts, on the same tab",
  await until(
    "the next recording",
    async () => {
      const next = await session();
      return (
        next?.recording === true &&
        next.name === "B" &&
        next.startedAt !== frozenFrom?.startedAt &&
        next.tabId === frozenFrom?.tabId
      );
    },
    120,
  ),
);
await Bun.sleep(Math.max(0, FROZEN_MS - (Date.now() - frozenAt)) + 1500);
await tick();
const thawed = await stepsOf("B", "check");
check(
  "a page frozen as Terminer is pressed: the step it sends once it thaws is not the next recording's",
  thawed !== null && fills(thawed) === 0 && !JSON.stringify(thawed).includes(TYPED),
  kinds(thawed),
);
await panel.click("#stop");
await panel.click("#clear");
await panel.click("#clear");
await until("the recording cleared", async () => (await session()) === null);

// Effacer while a field is typed in: the next recording does not write it.
await chooseSurface("popup");
await app.goto(`${origin}/form`);
await startOnForm("A");
await app.locator(FIELD).click();
await app.keyboard.type(TYPED);
await openPopup();
await popup.click("#clear");
await until("the recording cleared", async () => (await session()) === null);
await startOnForm("B");
await tick();
const wiped = await stepsOf("B", "check");
check(
  "Effacer while a field is typed in: the next recording does not write it",
  wiped !== null && fills(wiped) === 0 && !JSON.stringify(wiped).includes(TYPED),
  kinds(wiped),
);
await cleared();

// A select opened with a key in the ended recording: the option chosen in the next one is its only step, not the
// opening's click too.
await app.goto(`${origin}/typing`);
await startOnForm("A");
await app.locator("#bureau").focus();
await app.keyboard.press("Enter");
await cleared();
await startOnForm("B");
await app.keyboard.press("Enter");
await until("the option's step", async () => (await stepCount()) >= 2);
await Bun.sleep(800);
const chosen = (await stepsOf("B", "click")) ?? [];
check(
  "a select opened with a key before the end: the next recording has the option chosen, not the opening",
  chosen.length === 2 &&
    chosen[1]?.kind === "click" &&
    !JSON.stringify(chosen[1]).includes('"combobox"'),
  JSON.stringify(chosen.map(({ kind, target }) => [kind, target?.description.role ?? null])),
);
await cleared();

for (const where of ["widget", "panel", "popup"] as const) {
  for (const left of ["after", "before"] as const) {
    for (const next of ["start", "resume"] as const) {
      await scenario(where, left, next);
    }
  }
}

await context.close();
await server.stop(true);
finish();
