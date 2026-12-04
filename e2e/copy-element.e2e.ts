#!/usr/bin/env bun
// The element card in Playwright's Chromium: everything after `Alt+Shift+F`, which Playwright cannot press, so the
// test sends the page the message the command sends (`pointToCopy` in src/background.ts; the key itself is
// e2e/live-check.ts). A native click chooses the element; the clipboard is read back in the page.
// Usage: bun run test:e2e
import { readdir, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { SessionSchema } from "../src/session.ts";
import { launch, popupDriver } from "./kit.ts";

const COPIED = "Élément copié. Colle-le dans ta conversation.";
const SAVED = "Cette page refuse la copie. Fiche enregistrée dans Téléchargements/stepcapture.";

const PAGE = `<!doctype html><html lang="fr"><head><title>Dossiers</title></head><body>
<h1>Dossiers</h1>
<table><caption>Dossiers en cours</caption>
<thead><tr><th>N°</th><th>Demandeur</th><th>Actions</th></tr></thead>
<tbody><tr><td>2024-117</td><td>Dubois</td><td><button type="button">Archiver</button></td></tr>
<tr><td>2024-118</td><td>Martin</td><td><button type="button" id="target">Archiver</button></td></tr></tbody></table>
<p><label for="pw">Mot de passe</label> <input id="pw" type="password"></p>
<p><label for="who">Nom</label> <input id="who"></p>
<p id="out"></p>
<script>document.querySelector('#target').addEventListener('click', () => { document.querySelector('#out').textContent = 'Archivé'; });</script>
</body></html>`;

const server = Bun.serve({
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
    if (pathname === "/refused") {
      headers["permissions-policy"] = "clipboard-write=()";
    }
    return new Response(PAGE, { headers });
  },
});
const origin = `http://127.0.0.1:${String(server.port)}`;

const realDownloads = (): Promise<number | null> =>
  stat(join(homedir(), "Downloads")).then(
    ({ mtimeMs }) => mtimeMs,
    () => null,
  );
const realDownloadsBefore = await realDownloads();
const { context, worker, port, profile, downloads } = await launch({ headless: true });
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
const page = context.pages()[0] ?? (await context.newPage());
const popup = popupDriver(worker, port);
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

async function poll<T>(attempt: () => Promise<T | null>, times = 50): Promise<T | null> {
  for (let tried = 0; tried < times; tried += 1) {
    const value = await attempt();
    if (value !== null) {
      return value;
    }
    await Bun.sleep(100);
  }
  return null;
}

/** What `Alt+Shift+F` sends the top frame of the active tab. */
async function pointToCopy(): Promise<void> {
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}/*` });
    if (tab?.id === undefined) {
      throw new Error("No test tab.");
    }
    await chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 });
  }, origin);
  await Bun.sleep(200);
}

async function clickOn(selector: string): Promise<void> {
  const box = await page.locator(selector).boundingBox();
  if (box === null) {
    throw new Error(`${selector} is not on screen.`);
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

interface Clip {
  readonly types: readonly string[];
  readonly text: string;
  readonly imageWidth: number;
}

function clipboard(): Promise<Clip> {
  return page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    if (item === undefined) {
      return { types: [], text: "", imageWidth: 0 };
    }
    const text = item.types.includes("text/plain")
      ? await (await item.getType("text/plain")).text()
      : "";
    const imageWidth = item.types.includes("image/png")
      ? (await createImageBitmap(await item.getType("image/png"))).width
      : 0;
    return { types: [...item.types], text, imageWidth };
  });
}

/** The clipboard once it holds a card that `accept` takes. */
function clipboardOnce(accept: (clip: Clip) => boolean): Promise<Clip | null> {
  return poll(async () => {
    const clip = await clipboard().catch(() => null);
    return clip !== null && accept(clip) ? clip : null;
  });
}

const notice = (): Promise<string> =>
  page.evaluate(() => document.querySelector("html > div[role=status]")?.textContent ?? "");

const picking = (): Promise<boolean> =>
  page.evaluate(() =>
    [...document.documentElement.children].some(
      (node) => node instanceof HTMLDivElement && node.style.borderColor === "rgb(217, 72, 15)",
    ),
  );

try {
  await page.goto(`${origin}/page`);
  await page.fill("#pw", "secret-pw");
  await page.fill("#who", "Dupont");
  await page.evaluate(() => navigator.clipboard.writeText("before"));

  await pointToCopy();
  check("the shortcut's message puts the page in pointing mode", await picking());
  await clickOn("#target");
  const clip = await clipboardOnce(({ text }) => text.startsWith("## Element"));
  check(
    "the card reaches the clipboard as text and as a PNG image cropped on the element",
    clip !== null &&
      clip.types.includes("text/plain") &&
      clip.types.includes("image/png") &&
      clip.imageWidth > 0 &&
      clip.imageWidth < 400,
    `${JSON.stringify(clip?.types)}, image ${String(clip?.imageWidth)} px wide`,
  );
  const text = clip?.text ?? "";
  check(
    "the text reads as a card: the element, its page, its XPath candidates and its DOM",
    text.startsWith(`## Element: button "Archiver"\n\n- page: ${origin}/page · "Dossiers"\n`) &&
      text.includes('- target: role button · name "Archiver" · under "Dossiers"') &&
      /- xpath candidates[^\n]*\n {2}- `[^`]+` \(1, /u.test(text) &&
      text.includes("```html\n"),
    text,
  );
  check(
    "the card places the element in its table row",
    text.includes('- in table "Dossiers en cours", row 2 of 2, column "Actions"') &&
      text.includes("N°: 2024-118 · Demandeur: Martin"),
    text,
  );
  check("the click is swallowed: the page does not react", (await page.textContent("#out")) === "");
  check(
    "the page confirms the copy",
    (await poll(async () => ((await notice()) === COPIED ? true : null))) === true,
    await notice(),
  );
  check(
    "the injected UI stays out of the card",
    !text.includes(COPIED) && !text.includes("217, 72, 15"),
    text,
  );

  await pointToCopy();
  await clickOn("#pw");
  const password = await clipboardOnce(({ text: card }) => card.includes("Mot de passe"));
  check(
    "a password is masked in the card",
    password !== null &&
      password.text.includes("value `••••`") &&
      !password.text.includes("secret-pw"),
    password?.text,
  );

  await pointToCopy();
  await page.keyboard.press("Escape");
  check("Esc leaves pointing mode", !(await picking()));
  await page.evaluate(() => navigator.clipboard.writeText("after Esc"));
  await clickOn("#target");
  await Bun.sleep(1000);
  check(
    "after Esc a click reaches the page and copies nothing",
    (await page.textContent("#out")) === "Archivé" && (await clipboard()).text === "after Esc",
  );

  await page.evaluate(() => {
    document.querySelector("#out")!.textContent = "";
  });
  await page.bringToFront();
  await popup.open();
  await popup.run("document.querySelector('#mask').checked = true, 1");
  await popup.start("Carte pendant un enregistrement");
  await popup.waitText("#summary", (summary) => summary.includes("en cours"));
  await page.bringToFront();
  const stepsOf = async (): Promise<number> =>
    SessionSchema.nullable().parse(
      await worker.evaluate(
        async () => (await chrome.storage.local.get("session"))["session"] ?? null,
      ),
    )?.steps.length ?? -1;
  const before = await poll(async () => ((await stepsOf()) >= 1 ? stepsOf() : null));
  await page.evaluate(() => navigator.clipboard.writeText("recording"));
  await pointToCopy();
  await clickOn("#target");
  await clipboardOnce(({ text: card }) => card.includes('button "Archiver"'));
  await Bun.sleep(1500);
  check(
    "during a recording the card of a button adds no click step",
    before !== null && (await stepsOf()) === before,
    `${String(before)} then ${String(await stepsOf())}`,
  );
  await pointToCopy();
  await clickOn("#who");
  const masked = await clipboardOnce(({ text: card }) => card.includes('label "Nom"'));
  check(
    "a recording that masks typed values masks them in the card",
    masked !== null && masked.text.includes("value `••••`") && !masked.text.includes("Dupont"),
    masked?.text,
  );

  await page.goto(`${origin}/refused`);
  await pointToCopy();
  await clickOn("#target");
  const saved = await poll(async () => {
    const root = join(downloads, "stepcapture");
    for (const folder of await readdir(root).catch(() => [])) {
      const files = await readdir(join(root, folder)).catch((): string[] => []);
      if (
        folder.includes("element") &&
        files.includes("element.md") &&
        files.includes("element.png")
      ) {
        return join(root, folder);
      }
    }
    return null;
  });
  const savedText = saved === null ? "" : await Bun.file(join(saved, "element.md")).text();
  check(
    "a page that refuses the copy gets the card as files in the downloads",
    savedText.startsWith('## Element: button "Archiver"') &&
      savedText.includes("- screenshot: ![element](element.png)"),
    saved ?? "no folder",
  );
  check(
    "the page says the copy was refused and where the card went",
    (await poll(async () => ((await notice()) === SAVED ? true : null))) === true,
    await notice(),
  );
  check(
    "the user's real Downloads folder is untouched",
    (await realDownloads()) === realDownloadsBefore,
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
