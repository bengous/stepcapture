// What the tester was doing as a recording ends stays with it: a field typed in and still focused as Terminer is pressed
// (the widget's Terminer leaves it focused) is that recording's last step, and nothing of it reaches the recording
// started next, nor the same one resumed, even once the field is left after the end. Terminer and Reprendre are
// pressed from the widget, the side panel and the popup; the field is left before the end, or after it. On the kit's
// form, in Playwright's Chromium with the unpacked extension. Usage: bun e2e/recording-end.e2e.ts (after bun run build).
import { checks, recordingOf, until } from "./checks.ts";
import { launch, popupDriver, startApp } from "./kit.ts";
import { clickPart, storeOf } from "./widget-kit.ts";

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

/** Ticks the form's box: the one gesture after the end. */
async function tick(): Promise<void> {
  const before = await stepCount();
  await app.locator('input[name="actif"]').click();
  await until("the box's step", async () => (await stepCount()) > before);
  // A step of the field left before, which this gesture would write first, has had time to come.
  await Bun.sleep(800);
}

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
  const ended = (await session())?.steps ?? [];
  check(
    `${label}: the ended recording has the field's step, once`,
    fills(ended) === 1 && JSON.stringify(ended).includes(TYPED),
    ended.map(({ kind }) => kind).join(" → "),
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
  const steps = (await session())?.steps ?? [];
  const after = next === "start" ? steps : steps.slice(ended.length);
  check(
    `${label}: no gesture of the ended recording comes after it`,
    fills(after) === 0 && !JSON.stringify(after).includes(TYPED) && after.at(-1)?.kind === "check",
    after.map(({ kind }) => kind).join(" → "),
  );
  await openPopup();
  if (await isRecording()) {
    await popup.click("#stop");
  }
  await popup.click("#clear");
  await until("the recording cleared", async () => (await session()) === null);
}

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
const cleared = (await session())?.steps ?? [];
check(
  "Effacer while a field is typed in: the next recording does not write it",
  fills(cleared) === 0 && !JSON.stringify(cleared).includes(TYPED),
  cleared.map(({ kind }) => kind).join(" → "),
);
await openPopup();
await popup.click("#stop");
await popup.click("#clear");
await until("the recording cleared", async () => (await session()) === null);

// A select opened with a key in the ended recording: the option chosen in the next one is its only step, not the
// opening's click too.
await app.goto(`${origin}/typing`);
await startOnForm("A");
await app.locator("#bureau").focus();
await app.keyboard.press("Enter");
await openPopup();
await popup.click("#stop");
await popup.click("#clear");
await until("the recording cleared", async () => (await session()) === null);
await startOnForm("B");
await app.keyboard.press("Enter");
await until("the option's step", async () => (await stepCount()) >= 2);
await Bun.sleep(800);
const chosen = (await session())?.steps ?? [];
check(
  "a select opened with a key before the end: the next recording has the option chosen, not the opening",
  chosen.length === 2 &&
    chosen[1]?.kind === "click" &&
    !JSON.stringify(chosen[1]).includes('"combobox"'),
  JSON.stringify(chosen.map(({ kind, target }) => [kind, target?.description.role ?? null])),
);
await openPopup();
await popup.click("#stop");
await popup.click("#clear");
await until("the recording cleared", async () => (await session()) === null);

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
