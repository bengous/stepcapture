// A step the service worker cannot keep is said on the toolbar icon of the recorded tab: the page that sent it has no
// one to tell, and the step would otherwise be lost without a sign. The worker's storage refuses to write the
// recording while a box is ticked; the icon then shows "!" and says why, and the recording goes on once storage writes
// again. The warning belongs to that recording: it stays through a navigation of the tab, a shortcut's clearing and
// once stopped, and goes when the recording is cleared or replaced. A storage that refuses every write, the warning's
// own included, still gets it on the icon.
// Usage: bun run test:e2e step-lost
import { SessionSchema } from "../src/export/session.ts";
import { launch, popupDriver, startApp } from "./kit.ts";
import { partText, storeOf } from "./widget-kit.ts";

const REFUSED = "storage refused by the check";

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { chooseSurface } = storeOf(worker);
const failures: string[] = [];
/** What the popup, the side panel and the widget say of the lost step, after its reason. */
const MISSED = "Elle manquera à l'export.";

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

/** What the toolbar icon of the recorded tab shows. */
function icon(): Promise<{ badge: string; title: string }> {
  return worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}/*` });
    return {
      badge: await chrome.action.getBadgeText({ tabId: tab?.id }),
      title: await chrome.action.getTitle({ tabId: tab?.id }),
    };
  }, origin);
}

/** Waits until `accept` holds, `seconds` at most, and gives the last value read. */
async function until<T>(
  read: () => Promise<T>,
  accept: (value: T) => boolean,
  seconds = 5,
): Promise<T> {
  let value = await read();
  for (let tried = 0; tried < seconds * 10 && !accept(value); tried += 1) {
    await Bun.sleep(100);
    value = await read();
  }
  return value;
}

try {
  // The widget shows as the step is lost: the warning must reach it without another step.
  await chooseSurface("widget");
  const app = await context.newPage();
  await app.goto(`${origin}/form`);
  await app.bringToFront();
  await popup.open();
  await popup.start("Étape perdue");
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  const before = await until(stepCount, (count) => count >= 1);
  check("the recording starts with its first step", before === 1, `${String(before)} steps`);
  check("the icon says nothing before a step is lost", (await icon()).badge === "");
  // The side panel is open as the step is lost: it is told.
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html?surface=panel`);
  await panel.waitForSelector("#session:not([hidden])");
  await app.bringToFront();

  await worker.evaluate((reason) => {
    const local = chrome.storage.local;
    const write = local.set.bind(local);
    Object.assign(globalThis, { stepcaptureWrite: write });
    local.set = (items: Record<string, unknown>) =>
      "session" in items ? Promise.reject(new Error(reason)) : write(items);
  }, REFUSED);
  await app.getByLabel("Actif").click();
  const lost = await until(icon, ({ badge }) => badge !== "");
  check(
    'a step the worker cannot keep shows "!" on the icon',
    lost.badge === "!",
    JSON.stringify(lost),
  );
  check(
    "the icon's title says a step was not kept, and why",
    lost.title.includes("une étape n'a pas pu être enregistrée") && lost.title.includes(REFUSED),
    lost.title,
  );
  check("the lost step is not in the recording", (await stepCount()) === before);

  // Where the tester follows the recording says it too, for as long as the icon does.
  const said = (text: string): boolean =>
    text.startsWith("Une étape n'a pas pu être enregistrée") &&
    text.includes(REFUSED) &&
    text.endsWith(MISSED);
  await panel
    .locator("#lost")
    .waitFor({ state: "visible", timeout: 5000 })
    .catch(() => null);
  const inPanel = await panel.locator("#lost").textContent();
  check(
    "the side panel open meanwhile says a step was lost, and why",
    said(inPanel ?? "") && (await panel.locator("#lost").isVisible()),
    inPanel ?? "",
  );
  await app.bringToFront();
  const cdp = await context.newCDPSession(app);
  const inWidget = await until(
    () => partText(cdp, "class", "lost").then((text) => text ?? ""),
    said,
  );
  check("so does the widget shown on the page, with no other step", said(inWidget), inWidget);
  await popup.open();
  const inPopup = await popup.waitText("#lost", said).catch(() => "");
  check("and the popup", said(inPopup) && (await popup.visible("#lost")), inPopup);
  await app.bringToFront();
  await chooseSurface("panel");

  await worker.evaluate(() => {
    const write: unknown = Reflect.get(globalThis, "stepcaptureWrite");
    if (typeof write === "function") {
      chrome.storage.local.set = write as typeof chrome.storage.local.set;
    }
  });
  await app.getByLabel("Actif").click();
  const after = await until(stepCount, (count) => count > before);
  check(
    "the recording goes on once storage writes again",
    after === before + 1,
    `${String(after)} steps`,
  );

  // A navigation resets the tab's icon: the warning of its recording comes back once the page has loaded.
  await app.goto(`${origin}/form?again`);
  await until(stepCount, (count) => count > after);
  const navigated = await until(icon, ({ badge }) => badge === "!");
  check(
    "the warning comes back after the recorded tab navigates",
    navigated.badge === "!" && navigated.title.includes(REFUSED),
    JSON.stringify(navigated),
  );

  // The popup's "Capturer un élément" clears the icon's warning as a shortcut does, then puts back the lost step's.
  await popup.open();
  await popup.click("#copy");
  await Bun.sleep(500);
  await app.keyboard.press("Escape");
  const afterCopy = await icon();
  check(
    "the warning of the lost step comes back once a shortcut's own warning is cleared",
    afterCopy.badge === "!" && afterCopy.title.includes(REFUSED),
    JSON.stringify(afterCopy),
  );
  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const stopped = await icon();
  check(
    "the warning stays once the recording stops: its export misses the step",
    stopped.badge === "!",
    JSON.stringify(stopped),
  );
  await popup.click("#clear");
  await until(
    () => popup.visible("#start-form"),
    (shown) => shown,
  );
  const cleared = await until(icon, ({ badge }) => badge === "");
  check(
    "clearing the recording takes the warning off",
    cleared.badge === "",
    JSON.stringify(cleared),
  );

  // A warning left in storage by a recording the new one replaces (`stepLost`, `src/worker/step-lost.ts`).
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}/*` });
    await chrome.storage.local.set({
      stepLost: { tabId: tab?.id, reason: "an earlier recording" },
    });
    await chrome.action.setBadgeText({ tabId: tab?.id, text: "!" });
  }, origin);
  await popup.start("Nouvel enregistrement");
  await popup.waitText("#summary", (text) => text.startsWith("En cours ·"));
  const fresh = await until(icon, ({ badge }) => badge === "");
  check(
    "a new recording in the tab starts without the warning of the one it replaces",
    fresh.badge === "",
    JSON.stringify(fresh),
  );

  // A full disk refuses every write, the warning's own included: the icon says it all the same.
  await until(stepCount, (count) => count >= 1);
  await worker.evaluate((reason) => {
    chrome.storage.local.set = () => Promise.reject(new Error(reason));
  }, REFUSED);
  await app.getByLabel("Actif").click();
  const full = await until(icon, ({ badge }) => badge !== "");
  check(
    'a step lost while storage refuses every write still shows "!" on the icon',
    full.badge === "!" && full.title.includes(REFUSED),
    JSON.stringify(full),
  );
  await popup.open();
  const keptByWorker = await popup
    .waitText("#lost", (text) => text.includes(REFUSED))
    .catch(() => "");
  check(
    "and the popup opened then says it, from the service worker",
    keptByWorker.endsWith(MISSED),
    keptByWorker,
  );
} finally {
  await context.close();
  await server.stop(true);
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
}
process.exit(failures.length > 0 ? 1 : 0);
