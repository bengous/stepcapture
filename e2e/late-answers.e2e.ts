// What the service worker does late belongs to the recording it began for: a step whose reading of the recording is
// held while the recording is cleared and another started, an end whose wait for the page outlasts a clear and a new
// start or another end and a resume, a lost step's warning held while the recording is replaced. Each is held in the
// service worker by wrapping the Chrome call it awaits, released once the next recording runs. On the kit's pages, in
// Playwright's Chromium with the unpacked extension. Usage: bun e2e/late-answers.e2e.ts (after bun run build).
import type { Page } from "playwright";

import { checks, exported, recordingOf, until } from "./checks.ts";
import { launch, popupDriver, readExport, startApp } from "./kit.ts";
import { partText, storeOf } from "./widget-kit.ts";

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { check, finish } = checks();
const { session, stepCount } = recordingOf(worker);
await storeOf(worker).chooseSurface("popup");

const panel = await context.newPage();
await panel.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html?surface=panel`);
const app = await context.newPage();
const BOX = 'input[name="actif"]';

/** Sends a request as the popup does, from the panel's page; `wait` false leaves it running. */
function ask(request: object, wait = true): Promise<unknown> {
  return panel.evaluate(
    ({ sent, waits }) => {
      const answer = chrome.runtime.sendMessage(sent);
      return waits ? answer : null;
    },
    { sent: request, waits: wait },
  );
}

/** Starts a recording named `name` on `page`, brought to the front so that it is the active tab. */
async function startOn(page: Page, name: string, maskValues = false): Promise<boolean> {
  await page.bringToFront();
  await ask({ type: "start", name, maskValues });
  return until(
    `${name}'s first step`,
    async () => (await session())?.name === name && (await stepCount()) >= 1,
  );
}

/** Ends and clears whatever recording is left. */
async function cleared(): Promise<void> {
  await ask({ type: "stop" }).catch(() => null);
  await ask({ type: "clear" });
}

/**
 * Wraps a Chrome call of the service worker (`path`, from `chrome`) so that its first call whose arguments `match`
 * names, made under a function named `caller` when one is given (the build keeps the source's names), is held, its
 * answer kept until `release`, and the others pass. `answer` "refuse" rejects it at once instead, leaving the
 * held flag to the hold armed before it; "refuse-late" rejects it at `release`.
 */
async function hold(
  path: string,
  match: string,
  answer: "late" | "refuse" | "refuse-late" = "late",
  caller = "",
): Promise<void> {
  await worker.evaluate(
    ({ at, named, kind, under }) => {
      const [area, ...rest] = at.split(".");
      const name = rest.pop() ?? "";
      let owner: Record<string, unknown> =
        (chrome as unknown as Record<string, Record<string, unknown>>)[area ?? ""] ?? {};
      for (const key of rest) {
        owner = owner[key] as Record<string, unknown>;
      }
      const original = (owner[name] as (...args: unknown[]) => Promise<unknown>).bind(owner);
      const held = globalThis as unknown as { held: boolean; release: () => void };
      if (kind !== "refuse") {
        held.held = false;
      }
      let armed = true;
      owner[name] = (...args: unknown[]): Promise<unknown> => {
        if (
          !armed ||
          !JSON.stringify(args).includes(named) ||
          !(new Error().stack ?? "").includes(under)
        ) {
          return original(...args);
        }
        armed = false;
        if (kind === "refuse") {
          return Promise.reject(new Error("refused by the check"));
        }
        held.held = true;
        const result = kind === "late" ? original(...args) : null;
        return new Promise((resolve, reject) => {
          held.release = () => {
            if (kind === "late") {
              resolve(result);
            } else {
              reject(new Error("refused by the check"));
            }
          };
        });
      };
    },
    { at: path, named: match, kind: answer, under: caller },
  );
}

const isHeld = (): Promise<boolean> =>
  worker.evaluate(() => (globalThis as unknown as { held: boolean }).held);
const release = (): Promise<void> =>
  worker.evaluate(() => {
    (globalThis as unknown as { release: () => void }).release();
  });

// 1. A step of A whose reading of the recording is held; A is cleared and B started in another tab: B does not get it,
//    and a fresh click of B is its step.
await app.goto(`${origin}/form`);
const other = await context.newPage();
await other.goto(`${origin}/done`);
check("a step held: A starts", await startOn(app, "A"));
await hold("storage.local.get", "session", "late", "handlePage");
await app.locator(BOX).click();
check("a step held: its reading of the recording is held", await until("the held reading", isHeld));
await ask({ type: "clear" });
check("a step held: B starts in another tab", await startOn(other, "B"));
await release();
await Bun.sleep(1500);
const held = (await session())?.steps ?? [];
check(
  "a step of A held while A is cleared and B started: B does not get it",
  held.length === 1 && held[0]?.kind === "navigate" && held[0].url.endsWith("/done"),
  held.map(({ kind }) => kind).join(" → "),
);
await other.getByRole("button", { name: "Voir" }).first().click();
check(
  "a step of A held while A is cleared and B started: a fresh click of B is its step",
  await until("B's click", async () => (await session())?.steps.at(-1)?.kind === "click"),
);
// The periods of recording stay out of the export.
const run = await worker.evaluate(async () =>
  String((await chrome.storage.local.get("run"))["run"]),
);
await ask({ type: "stop" });
await other.bringToFront();
await popup.open();
const zip = await readExport(await exported(worker, popup));
check(
  "the export holds no period of recording",
  run.length > 8 &&
    !zip.json.includes(run) &&
    !zip.markdown.includes(run) &&
    !zip.html.includes(run) &&
    !("run" in JSON.parse(zip.json)),
  run,
);
await cleared();
await other.close();

// 2. An end of A whose wait for the page is held; A is cleared and B started in the same tab, or A ended again and
//    resumed: the recording that runs then goes on.
async function endHeld(next: "start" | "resume"): Promise<void> {
  const name = next === "start" ? "B" : "A";
  const label =
    next === "start"
      ? "an end of A held while A is cleared and B started"
      : "an end of A held while A is ended again and resumed";
  await app.goto(`${origin}/form`);
  check(`${label}: A starts`, await startOn(app, "A"));
  await hold("tabs.sendMessage", '"settle"');
  await ask({ type: "stop" }, false);
  check(`${label}: its wait for the page is held`, await until("the held settle", isHeld));
  if (next === "start") {
    await ask({ type: "clear" });
    check(`${label}: B starts in the same tab`, await startOn(app, "B"));
  } else {
    await ask({ type: "stop" });
    await ask({ type: "resume" });
    check(`${label}: A records again`, (await session())?.recording === true);
  }
  await release();
  await Bun.sleep(1500);
  const ended = await session();
  check(
    `${label}: ${name} goes on recording`,
    ended?.name === name && ended.recording,
    JSON.stringify({ name: ended?.name, recording: ended?.recording }),
  );
  await app.locator(BOX).click();
  check(
    `${label}: a fresh click of ${name} is its step`,
    await until(`${name}'s box`, async () => (await session())?.steps.at(-1)?.kind === "check"),
  );
  await cleared();
}
await endHeld("start");
await endHeld("resume");

// 3. A step of A refused by the storage, A cleared and B started in the same tab before its warning is written: the
//    warning held on the icon, or the refusal itself held. B says no lost step, on its screens and its icon.
async function lostThenReplaced(what: "the icon" | "the refusal"): Promise<void> {
  const label = `a lost step of A, ${what} held while A is cleared and B started`;
  await app.goto(`${origin}/form`);
  check(`${label}: A starts`, await startOn(app, "A"));
  const tabId = (await session())?.tabId ?? -1;
  if (what === "the icon") {
    await hold("action.setTitle", "Stepcapture : ");
    await hold("storage.local.set", '"session"', "refuse");
  } else {
    await hold("storage.local.set", '"session"', "refuse-late");
  }
  await app.locator(BOX).click();
  check(`${label}: ${what} is held`, await until("the hold", isHeld));
  await ask({ type: "clear" }, false);
  await ask({ type: "start", name: "B", maskValues: false }, false);
  await Bun.sleep(500);
  await release();
  check(
    `${label}: B starts in the same tab`,
    await until(
      "B's first step",
      async () => (await session())?.name === "B" && (await stepCount()) >= 1,
    ),
  );
  await Bun.sleep(1000);
  const warning = (await ask({ type: "step-lost" })) as { result: string | null };
  const badge = await worker.evaluate((tab) => chrome.action.getBadgeText({ tabId: tab }), tabId);
  check(
    `${label}: B says no lost step`,
    warning.result === null && badge === "",
    JSON.stringify({ warning: warning.result, badge }),
  );
  await cleared();
}

await lostThenReplaced("the icon");
await lostThenReplaced("the refusal");

// 4. A page's first question, whether a recording runs and masks, held while A is cleared and B started with the mask:
//    B's typing is masked all the same.
await app.goto(`${origin}/sign-in`);
check("a page's question held: A starts, unmasked", await startOn(app, "A"));
await hold("storage.local.get", "session", "late", "handlePage");
await app.reload();
check(
  "a page's question held: the new page's question is held",
  await until("the held status", isHeld),
);
await ask({ type: "clear" });
check("a page's question held: B starts, masked", await startOn(app, "B", true));
await release();
await Bun.sleep(800);
const SECRET = "Gadwall-Late-4471";
await app.locator("#mat-input-0").click();
await app.keyboard.type(SECRET);
await app.getByLabel("Gestionnaire").click();
check(
  "a page's question held: B has the field's step",
  await until(
    "B's fill",
    async () => (await session())?.steps.some(({ kind }) => kind === "fill") === true,
  ),
);
const masked = await session();
check(
  "a page's question held while A is cleared and B started with the mask: B masks what is typed",
  masked?.name === "B" && !JSON.stringify(masked.steps).includes(SECRET),
  JSON.stringify(masked?.steps.filter(({ kind }) => kind === "fill")).slice(0, 300),
);
await cleared();

// 5. What the widget is sent as the recording changes, its reading held; the recording ends meanwhile, and the widget
//    is sent that: the held view, older, does not come after it.
await storeOf(worker).chooseSurface("widget");
await app.goto(`${origin}/form`);
const cdp = await context.newCDPSession(app);
const shownState = async (): Promise<string> => (await partText(cdp, "class", "status")) ?? "";
check("a widget view held: A starts, the widget shows it", await startOn(app, "A"));
check(
  "a widget view held: the widget shows A",
  await until("the widget", async () => (await shownState()) !== ""),
);
await hold("storage.local.get", "widgetDismissed", "late", "push");
await app.locator(BOX).click();
check("a widget view held: the view of A's new step is held", await until("the held view", isHeld));
await ask({ type: "stop" });
check(
  "a widget view held: the widget says the recording ended",
  await until("the ended view", async () => (await shownState()).startsWith("Terminé")),
);
await release();
await Bun.sleep(1000);
const shownLast = await shownState();
check(
  "a widget view held while the recording ends: the widget still says it ended",
  shownLast.startsWith("Terminé"),
  shownLast,
);
await cleared();

await context.close();
await server.stop();
finish();
