// Deleting a step keeps the recording whole whatever storage refuses: a step stays with its screenshot until the
// recording without it is stored, so every screenshot the recording names is still in storage and it still exports.
// Storage refuses, in turn, each write of the deletion: forgetting the last export, the recording without the step,
// then the removal of its screenshot, which the tester is told stays until the recording is cleared. The side panel's
// last screenshot is captioned with the number its step has after the deletion. A deletion removes the step clicked,
// whichever list the click was on: two clicks before the list is drawn again, on the same step or on the next one, as
// from two views, remove that step once, or those two steps; a × held down, with the mouse or Space, while a step
// arrives is not lost. Steps whose capture was refused are told apart by when they were recorded.
// Usage: bun run test:e2e delete-step
import type { Page } from "playwright";

import { checks, exported, recordingOf, until } from "./checks.ts";
import type { ExportZip } from "./kit.ts";
import { exportMismatch, launch, popupDriver, readExport, startApp } from "./kit.ts";

const REFUSED = "storage refused by the check";
/** Which write of a deletion storage refuses. */
type Refused = "export" | "session" | "shot";

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { session, stepCount, stepsReach } = recordingOf(worker);

/** When each step of the recording was recorded, in order: which steps are left. */
const recordedAt = async (): Promise<string[]> =>
  (await session())?.steps.map(({ at }) => at) ?? [];
const { check, finish } = checks();

/** The screenshots the recording names that storage lacks, and those storage holds that the recording does not name. */
function shotsHeld(): Promise<{ missing: string[]; unnamed: string[] }> {
  return worker.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    const stored = all["session"] as { steps: { shot: string | null }[] } | undefined;
    const named = (stored?.steps ?? []).flatMap(({ shot }) => (shot === null ? [] : [shot]));
    const held = Object.keys(all).filter((key) => key.startsWith("shot:"));
    return {
      missing: named.filter((key) => !held.includes(key)),
      unnamed: held.filter((key) => !named.includes(key)),
    };
  });
}

/** Has storage refuse one write of a deletion, until `allow`. */
async function refuse(what: Refused): Promise<void> {
  await worker.evaluate(
    ({ refused, reason }) => {
      const local = chrome.storage.local;
      const kept = { set: local.set.bind(local), remove: local.remove.bind(local) };
      Object.assign(globalThis, { stepcaptureStorage: kept });
      local.set = (items: Record<string, unknown>) =>
        refused === "session" && "session" in items
          ? Promise.reject(new Error(reason))
          : kept.set(items);
      local.remove = (keys: string | string[]) => {
        const named = Array.isArray(keys) ? keys : [keys];
        const refuses =
          refused === "export"
            ? named.includes("export")
            : refused === "shot" && named.some((key) => key.startsWith("shot:"));
        return refuses ? Promise.reject(new Error(reason)) : kept.remove(keys);
      };
    },
    { refused: what, reason: REFUSED },
  );
}

const stepsIn = (zip: ExportZip): number =>
  (JSON.parse(zip.json) as { steps: unknown[] }).steps.length;

/** Holds the next deletion where it forgets the last export, until `release`: a click then waits for its answer. */
async function hold(): Promise<void> {
  await worker.evaluate(() => {
    const local = chrome.storage.local;
    const remove = local.remove.bind(local);
    const held = Promise.withResolvers<null>();
    Object.assign(globalThis, { stepcaptureRelease: held.resolve });
    local.remove = async (keys: string | string[]) => {
      if (keys === "export" || (Array.isArray(keys) && keys.includes("export"))) {
        local.remove = remove;
        await held.promise;
      }
      return remove(keys);
    };
  });
}

async function release(): Promise<void> {
  await worker.evaluate(() => {
    const free: unknown = Reflect.get(globalThis, "stepcaptureRelease");
    if (typeof free === "function") {
      free(null);
    }
  });
}

async function allow(): Promise<void> {
  await worker.evaluate(() => {
    const kept: unknown = Reflect.get(globalThis, "stepcaptureStorage");
    if (typeof kept === "object" && kept !== null) {
      Object.assign(chrome.storage.local, kept);
    }
  });
}

/**
 * The side panel, which stands beside the page, the page staying the active tab: here, in a window of its own. The
 * toolbar popup opens in the last window focused, which a key pressed in that one makes it.
 */
async function openPanel(): Promise<Page> {
  const opening = context.waitForEvent("page");
  await worker.evaluate(
    async (url) => {
      await chrome.windows.create({ url, focused: false });
    },
    `chrome-extension://${new URL(worker.url()).host}/popup.html?surface=panel`,
  );
  const panel = await opening;
  await panel.waitForSelector("#session:not([hidden])");
  return panel;
}

try {
  const app = await context.newPage();
  await app.goto(`${origin}/form`);
  await app.bringToFront();
  await popup.open();
  await popup.start("Suppression");
  await stepsReach(1);
  for (let clicked = 1; clicked <= 7; clicked += 1) {
    await app.getByLabel("Actif").click();
    await stepsReach(1 + clicked);
  }
  const panel = await openPanel();

  // A step arrives while the tester holds a step's × down: the list drawn anew would lose the press and its click.
  const pressedOn = await recordedAt();
  const cross = await panel.locator("#steps li.step button").first().boundingBox();
  await panel.mouse.move((cross?.x ?? 0) + 4, (cross?.y ?? 0) + 4);
  await panel.mouse.down();
  await app.getByLabel("Actif").click();
  await stepsReach(pressedOn.length + 1);
  await panel.mouse.up();
  const arrived = (await recordedAt()).at(-1) ?? "";
  await until(
    "the step pressed deleted",
    async () => !(await recordedAt()).includes(pressedOn[0] ?? ""),
  );
  const afterPress = await recordedAt();
  check(
    "a step's × held down while a step arrives deletes that step on release",
    JSON.stringify(afterPress) === JSON.stringify([...pressedOn.slice(1), arrived]),
    `left: ${afterPress.join(", ")}; pressed on: ${pressedOn.join(", ")}`,
  );

  // A release the page never hears (let go in another window) does not keep the list from showing the new step.
  await panel.mouse.move((cross?.x ?? 0) + 4, (cross?.y ?? 0) + 4);
  await panel.mouse.down();
  await app.getByLabel("Actif").click();
  const listed = await stepsReach(afterPress.length + 1);
  const drawn = await until(
    "the list to show the step",
    async () => (await panel.locator("#steps li.step").count()) === (listed?.steps.length ?? 0),
  );
  check("a list held down shows the step that arrived a moment later, still pressed", drawn);
  await panel.mouse.up();

  // Space on a button clicks it on its release: a step arriving while Space is held down must not lose it either.
  const spacedOn = await recordedAt();
  await panel.locator("#steps li.step button").first().focus();
  await panel.keyboard.down(" ");
  await app.getByLabel("Actif").click();
  await stepsReach(spacedOn.length + 1);
  await panel.keyboard.up(" ");
  const spaceArrived = (await recordedAt()).at(-1) ?? "";
  await until(
    "the step deleted with Space",
    async () => !(await recordedAt()).includes(spacedOn[0] ?? ""),
  );
  const afterSpace = await recordedAt();
  check(
    "a step's × held with Space while a step arrives deletes that step on release",
    JSON.stringify(afterSpace) === JSON.stringify([...spacedOn.slice(1), spaceArrived]),
    `left: ${afterSpace.join(", ")}; pressed on: ${spacedOn.join(", ")}`,
  );

  // The toolbar popup opens in the last window focused, which the keys made the side panel's.
  await app.bringToFront();
  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const recorded = await stepCount();
  check("the recording holds nine steps", recorded === 9, `${String(recorded)} steps`);
  const initially = await recordedAt();
  const errorLine = (): Promise<string> =>
    panel
      .locator("#error")
      .textContent()
      .then((text) => text ?? "");
  /** Clicks the first step's ×, and waits until the panel says the deletion was refused, or until `steps` are left. */
  const deleteFirst = async (steps: number | "refused"): Promise<void> => {
    await panel.locator("#steps li.step button").first().click();
    await (steps === "refused"
      ? until("the panel to say why", async () => (await errorLine()) !== "")
      : until(`${String(steps)} steps`, async () => (await stepCount()) === steps));
  };

  for (const what of ["export", "session"] as const) {
    await refuse(what);
    await deleteFirst("refused");
    await allow();
    const held = await shotsHeld();
    const said = await errorLine();
    check(
      `a deletion whose ${what} write is refused keeps the step`,
      (await stepCount()) === recorded && said === `L'étape n'a pas été supprimée : ${REFUSED}`,
      `${String(await stepCount())} steps, said: ${said}`,
    );
    check(
      `and every screenshot it names (${what} refused)`,
      held.missing.length === 0 && held.unnamed.length === 0,
      JSON.stringify(held),
    );
  }

  // The audit's case: the recording kept after a refused write must still export.
  await popup.open();
  const refusedZip = await readExport(await exported(worker, popup));
  const refusedSteps = stepsIn(refusedZip);
  const refusedMismatch = exportMismatch(refusedZip);
  check(
    "after the refusals the recording still exports, every step with its screenshot",
    refusedSteps === recorded && refusedMismatch === "",
    `${String(refusedSteps)} steps; ${refusedMismatch}`,
  );

  await refuse("shot");
  await deleteFirst("refused");
  await allow();
  const leftBehind = await shotsHeld();
  const said = await errorLine();
  check(
    "a deletion whose screenshot cannot be removed still deletes the step",
    (await stepCount()) === recorded - 1 && leftBehind.missing.length === 0,
    `${String(await stepCount())} steps, ${JSON.stringify(leftBehind)}`,
  );
  const leftAfterOne = await recordedAt();
  check(
    "the step deleted is the one clicked",
    JSON.stringify(leftAfterOne) === JSON.stringify(initially.slice(1)),
    `left: ${leftAfterOne.join(", ")}; recorded: ${initially.join(", ")}`,
  );
  check(
    "and says that its screenshot stays in the browser until the recording is cleared",
    leftBehind.unnamed.length === 1 && said.includes("reste") && said.includes(REFUSED),
    `said: ${said}`,
  );

  const kept = recorded - 2;
  await deleteFirst(kept);
  // The screenshot leaves storage after the step leaves the recording.
  await until("its screenshot removed", async () => (await shotsHeld()).unnamed.length === 1);
  const afterwards = await shotsHeld();
  check(
    "a deletion storage accepts removes the step and its screenshot",
    (await stepCount()) === kept &&
      afterwards.missing.length === 0 &&
      afterwards.unnamed.length === 1,
    `${String(await stepCount())} steps, ${JSON.stringify(afterwards)}`,
  );
  check(
    "so is the next one deleted",
    JSON.stringify(await recordedAt()) === JSON.stringify(initially.slice(2)),
    `left: ${(await recordedAt()).join(", ")}`,
  );
  const captioned = `Capture de l'étape ${String(kept)} :`;
  const caption = (): Promise<string> =>
    panel
      .locator("#last-shot figcaption")
      .textContent()
      .then((text) => text ?? "");
  await until("the caption renumbered", async () => (await caption()).startsWith(captioned));
  check(
    "the side panel captions its last screenshot with the number that step has now",
    (await caption()).startsWith(captioned),
    await caption(),
  );

  // Each click waits for its answer while the first deletion is held: the list stays the one clicked on.
  await panel.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    Object.assign(globalThis, { stepcaptureAnswered: 0 });
    chrome.runtime.sendMessage = ((message: { type?: string }) => {
      const sending = send(message) as Promise<unknown>;
      if (message.type === "delete") {
        void sending.finally(() => {
          Object.assign(globalThis, {
            stepcaptureAnswered: Number(Reflect.get(globalThis, "stepcaptureAnswered")) + 1,
          });
        });
      }
      return sending;
    }) as typeof chrome.runtime.sendMessage;
  });
  const answered = (): Promise<number> =>
    panel.evaluate(() => Number(Reflect.get(globalThis, "stepcaptureAnswered")));
  const clickTwice = async (first: number, second: number, answers: number): Promise<void> => {
    await hold();
    const buttons = panel.locator("#steps li.step button");
    await buttons.nth(first).click();
    await buttons.nth(second).click();
    await release();
    await until("both deletions answered", async () => (await answered()) === answers);
  };
  const before = await recordedAt();
  await clickTwice(0, 0, 2);
  const once = await recordedAt();
  check(
    "two clicks on a step before the list is drawn again delete that step once",
    JSON.stringify(once) === JSON.stringify(before.slice(1)),
    `left: ${once.join(", ")}; before: ${before.join(", ")}`,
  );
  const afterSecond = await errorLine();
  check(
    "and the second click, on a step deleted already, says nothing",
    afterSecond === "",
    `said: ${afterSecond}`,
  );
  await clickTwice(0, 1, 4);
  const both = await recordedAt();
  check(
    "a click on the next step of the same list deletes that step, not the one after",
    JSON.stringify(both) === JSON.stringify(once.slice(2)),
    `left: ${both.join(", ")}; before: ${once.join(", ")}`,
  );
  const remaining = both.length;

  await popup.open();
  const zip = await readExport(await exported(worker, popup));
  const steps = stepsIn(zip);
  const mismatch = exportMismatch(zip);
  check(
    "the recording exports, with every step left and its screenshot",
    steps === remaining && mismatch === "",
    `${String(steps)} steps; ${mismatch}`,
  );

  await popup.click("#clear");
  await until("the recording cleared", () => popup.visible("#start-form"));
  const cleared = await shotsHeld();
  check(
    "clearing the recording removes the screenshot a deletion left",
    cleared.unnamed.length === 0,
    JSON.stringify(cleared),
  );

  // Steps whose capture was refused have no screenshot: only when they were recorded tells them apart. The side
  // panel's window, which keys left the last focused, is closed for the toolbar popup to open.
  await panel.close();
  await app.bringToFront();
  await popup.open();
  await popup.start("Sans capture");
  await stepsReach(1);
  await worker.evaluate(() => {
    chrome.tabs.captureVisibleTab = (() =>
      Promise.reject(
        new Error("capture refused by the check"),
      )) as typeof chrome.tabs.captureVisibleTab;
  });
  for (let clicked = 1; clicked <= 3; clicked += 1) {
    await app.getByLabel("Actif").click();
    await stepsReach(1 + clicked);
  }
  await popup.open();
  await popup.click("#stop");
  await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
  const unshotPanel = await openPanel();
  const shotless = ((await session())?.steps ?? []).map(({ shot }) => shot);
  const unshot = await recordedAt();
  // The second step without a screenshot: the first one would be found by its screenshot alone.
  await unshotPanel.locator("#steps li.step button").nth(2).click();
  await until("a step deleted", async () => (await stepCount()) === unshot.length - 1);
  const leftUnshot = await recordedAt();
  check(
    "a step without a screenshot deleted is the one clicked, told apart by when it was recorded",
    shotless.slice(1).every((shot) => shot === null) &&
      JSON.stringify(leftUnshot) === JSON.stringify(unshot.toSpliced(2, 1)),
    `screenshots: ${JSON.stringify(shotless)}; left: ${leftUnshot.join(", ")}; recorded: ${unshot.join(", ")}`,
  );
} finally {
  await context.close();
  await server.stop(true);
}

finish();
