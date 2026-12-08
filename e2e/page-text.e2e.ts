// A step's text is what the page draws: a click on the page's background, which lands on `html`, is not named by the
// title, the styles and the scripts of its `head`, nor a block or a button by a style, a script, a `noscript` or a
// `template` inside it. On the kit's `/background` page, with the mask on, after a remark typed in an editable element:
// a click below the content, on a block's padding, on a button holding a style. Each step's text and name as stored,
// and the popup's line of the background click.
// Usage: bun e2e/page-text.e2e.ts (after bun run build).
import { rm } from "node:fs/promises";

import { SessionSchema } from "../src/export/session.ts";
import type { Session } from "../src/export/session.ts";
import { launch, popupDriver, startApp } from "./kit.ts";

const REMARK = "Remarque-Secrete-7310";
// What the page holds and does not draw: none of it may reach a step's text or name.
const UNDRAWN = [
  "Titre de l'onglet",
  "font:",
  "{",
  "headScript",
  "bodyScript",
  "Activez JavaScript",
  "Modèle de ligne",
];

const { server, origin } = startApp();
const { context, worker, port, profile } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

async function session(): Promise<Session | null> {
  const stored: unknown = await worker.evaluate(async () => {
    const { session: recording } = await chrome.storage.local.get("session");
    return recording ?? null;
  });
  return SessionSchema.nullable().parse(stored);
}

/** The recording once it holds `count` steps, 20 seconds at most. */
async function stepsReach(count: number): Promise<Session | null> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const now = await session();
    if ((now?.steps.length ?? 0) >= count) {
      return now;
    }
    await Bun.sleep(200);
  }
  return session();
}

const undrawnIn = (text: string): readonly string[] => UNDRAWN.filter((one) => text.includes(one));

try {
  const app = await context.newPage();
  await app.goto(`${origin}/background`);
  await app.bringToFront();
  await popup.open();
  await popup.run(`document.querySelector('#mask').checked = true, 1`);
  await popup.start("Fond de page");
  await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
  await stepsReach(1);

  await app.locator("#remark").click();
  await app.keyboard.type(REMARK);
  await stepsReach(2);

  const viewport = app.viewportSize() ?? { width: 1280, height: 720 };
  const background = { x: 20, y: viewport.height - 20 };
  const under = await app.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.localName ?? "",
    background,
  );
  check("the point below the content is the page's background, `html`", under === "html", under);
  await app.mouse.click(background.x, background.y);
  await stepsReach(4);
  const widget = await app.locator("#widget").boundingBox();
  await app.mouse.click((widget?.x ?? 0) + 4, (widget?.y ?? 0) + 4);
  await stepsReach(5);
  await app.locator("#styled").click();
  const recorded = await stepsReach(6);

  const steps = recorded?.steps ?? [];
  const targetOf = (tag: string) =>
    steps.flatMap((step) =>
      step.kind === "click" && step.target.description.openingTag.startsWith(tag)
        ? [step.target]
        : [],
    )[0];
  check(
    "the remark is a fill, then the three clicks are steps",
    steps.map((step) => step.kind).join(" ") === "navigate click fill click click click",
    steps.map((step) => step.kind).join(" "),
  );

  const page = targetOf("<html");
  const pageText = `${page?.description.text ?? ""} | ${page?.state.text ?? ""}`;
  check(
    "a click on the background holds none of what the head or a script holds, in its text or its state's",
    page !== undefined && undrawnIn(pageText).length === 0,
    `${pageText}\nfound: ${undrawnIn(pageText).join(", ")}`,
  );
  check(
    "a click on the background reads the page's drawn text, the remark masked",
    page !== undefined &&
      page.description.text.startsWith("Gestion du personnel · Fiche") &&
      page.description.text.includes("••••") &&
      !pageText.includes(REMARK),
    pageText,
  );

  const block = targetOf('<div class="card" id="widget"');
  const blockText = `${block?.description.text ?? ""} | ${block?.state.text ?? ""}`;
  check(
    "a block holding a style is read without it",
    block !== undefined &&
      undrawnIn(blockText).length === 0 &&
      block.description.text.includes("Texte du bloc"),
    blockText,
  );

  const button = targetOf("<button");
  check(
    "a button holding a style is named by its label alone",
    button?.description.name === "Valider" && button.description.text === "Valider",
    JSON.stringify(button?.description),
  );
  check(
    "each click's first XPath finds one element",
    [page, block, button].every((target) => target?.xpaths[0]?.matches === 1),
    JSON.stringify([page, block, button].map((target) => target?.xpaths[0])),
  );

  await popup.open();
  // The popup fills its list once the recording is read: wait for the last click's line.
  await popup.waitText("#steps", (text) => text.includes("Valider"));
  // The navigation's line names the page by its title, as the tab does.
  const lines = String(
    await popup.run(
      `Array.from(document.querySelectorAll('#steps li'), (one) => one.textContent).join('\\n')`,
    ),
  )
    .split("\n")
    .filter((line) => !line.startsWith("navigate"))
    .join("\n");
  check(
    "the popup's lines of the clicks hold none of what the head or a script holds",
    lines !== "" && undrawnIn(lines).length === 0,
    lines,
  );
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
