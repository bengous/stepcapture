#!/usr/bin/env bun
// The element card in Playwright's Chromium: everything after `Alt+Shift+F`, which Playwright cannot press, so the
// test sends the page the message the command sends (`runShortcut` in src/pages/shortcuts.ts; the key itself is
// e2e/live-check.ts). A native click chooses the element; the clipboard is read back in the page.
// Usage: bun run test:e2e
import { readdir, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { SessionSchema } from "../src/export/session.ts";
import type { Session } from "../src/export/session.ts";
import { PAGE as THEME_PAGE } from "../src/theme/palette.ts";
import {
  answerExpected,
  expectCardOpen,
  launch,
  POINTING_BORDER,
  popupDriver,
  rgbOf,
} from "./kit.ts";

const COPIED = "Élément copié. Collez-le dans votre conversation.";
const CARD_FOLDER = "recette/cartes";
const COPY_PROMPT = "Stepcapture : cliquez sur l'élément à copier (Échap pour annuler).";
const NOTICE_RGB = rgbOf(THEME_PAGE.noticeBackground);
/** The corner of a screenshot where the notice shows: 16 px from the right and bottom, 420 px wide at most. */
const NOTICE_CORNER = { width: 460, height: 240 } as const;
const OUTLINE_RGB = rgbOf(THEME_PAGE.highlight);
const HIGHLIGHT_RGB = rgbOf(THEME_PAGE.pointBorder);

const PAGE = `<!doctype html><html lang="fr"><head><title>Dossiers</title></head><body>
<h1>Dossiers</h1>
<table><caption>Dossiers en cours</caption>
<thead><tr><th>N°</th><th>Demandeur</th><th>Actions</th></tr></thead>
<tbody><tr><td>2024-117</td><td>Dubois</td><td><button type="button">Archiver</button></td></tr>
<tr><td>2024-118</td><td>Martin</td><td><button type="button" id="target">Archiver</button></td></tr></tbody></table>
<p><label for="pw">Mot de passe</label> <input id="pw" type="password"></p>
<p><label for="who">Nom</label> <input id="who"></p>
<p><span id="nameless">Libellé sans rôle</span></p>
<p id="out"></p>
<div id="frames"><iframe id="frame" title="Validation" src="/frame" style="width:300px;height:60px"></iframe></div>
<div id="host" style="width:300px"></div>
<button type="button" id="corner" style="position:fixed;right:24px;bottom:24px">Coin</button>
<script>
document.querySelector('#host').attachShadow({ mode: 'open' }).innerHTML = '<iframe title="Ombre" src="/frame?shadow" style="width:300px;height:60px"></iframe>';
document.querySelector('#target').addEventListener('click', () => { document.querySelector('#out').textContent += 'Archivé'; });
document.querySelector('#target').addEventListener('dblclick', () => { document.querySelector('#out').textContent += ' double'; });
</script>
</body></html>`;

const FRAME = `<!doctype html><html lang="fr"><head><title>Cadre</title></head><body>
<button type="button" id="confirm">Confirmer</button> <span id="state"></span>
<script>document.querySelector('#confirm').addEventListener('click', () => { document.querySelector('#state').textContent = 'Validé'; });</script>
</body></html>`;

const server = Bun.serve({
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
    if (pathname === "/refused") {
      headers["permissions-policy"] = "clipboard-write=()";
    }
    return new Response(pathname === "/frame" ? FRAME : PAGE, { headers });
  },
});
const port = server.port ?? 0;
const origin = `http://127.0.0.1:${String(port)}`;
// A host name that is not the local machine's: its http pages are not a secure context, where the clipboard is absent.
const insecure = `http://insecure.test:${String(port)}`;

const realDownloads = (): Promise<number | null> =>
  stat(join(homedir(), "Downloads")).then(
    ({ mtimeMs }) => mtimeMs,
    () => null,
  );
const realDownloadsBefore = await realDownloads();
const launched = await launch({
  headless: true,
  args: ["--host-resolver-rules=MAP insecure.test 127.0.0.1"],
});
const { context, worker, downloads } = launched;
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
const page = context.pages()[0] ?? (await context.newPage());
const popup = popupDriver(worker, launched.port);
const pageErrors: string[] = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") {
    pageErrors.push(message.text());
  }
});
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

async function tellTop(message: { readonly type: "copy" | "pick" }): Promise<void> {
  await worker.evaluate(
    async ({ url, sent }) => {
      const [tab] = await chrome.tabs.query({ url: `${url}/*` });
      if (tab?.id === undefined) {
        throw new Error("No test tab.");
      }
      await chrome.tabs.sendMessage(tab.id, sent, { frameId: 0 });
    },
    { url: new URL(page.url()).origin, sent: message },
  );
  await Bun.sleep(200);
}

const pointToCopy = (): Promise<void> => tellTop({ type: "copy" });

async function centreOf(selector: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).boundingBox();
  if (box === null) {
    throw new Error(`${selector} is not on screen.`);
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function clickOn(selector: string, clickCount = 1): Promise<void> {
  const { x, y } = await centreOf(selector);
  await page.mouse.move(x, y);
  await page.mouse.click(x, y, { clickCount });
}

interface Clip {
  readonly types: readonly string[];
  readonly text: string;
  readonly image: string | null;
}

function clipboard(): Promise<Clip> {
  return page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    if (item === undefined) {
      return { types: [], text: "", image: null };
    }
    const text = item.types.includes("text/plain")
      ? await (await item.getType("text/plain")).text()
      : "";
    const png = item.types.includes("image/png") ? await item.getType("image/png") : null;
    const image =
      png === null
        ? null
        : await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.addEventListener("load", () => {
              resolve(String(reader.result));
            });
            reader.readAsDataURL(png);
          });
    return { types: [...item.types], text, image };
  });
}

function clipboardOnce(accept: (clip: Clip) => boolean): Promise<Clip | null> {
  return poll(async () => {
    const clip = await clipboard().catch(() => null);
    return clip !== null && accept(clip) ? clip : null;
  });
}

interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly notice: number;
  readonly outline: number;
  readonly highlight: number;
  /** Where the first pixels of the notice's colour are, `x,y`, for the report of a failure. */
  readonly noticeAt: readonly string[];
}

/** An image's size, and how many of its pixels have the notice's colour (in its corner), the outline's and the highlight's. */
function pixelsOf(dataUrl: string | null): Promise<Pixels | null> {
  if (dataUrl === null) {
    return Promise.resolve(null);
  }
  return page.evaluate(
    async ({ url, notice, corner, outline, highlight }) => {
      const bytes = Uint8Array.from(
        atob(url.slice(url.indexOf(",") + 1)),
        (char) => char.codePointAt(0) ?? 0,
      );
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const drawing = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      if (drawing === null) {
        return null;
      }
      drawing.drawImage(bitmap, 0, 0);
      const { data } = drawing.getImageData(0, 0, bitmap.width, bitmap.height);
      const near = (at: number, rgb: readonly number[]): boolean =>
        rgb.every((value, offset) => Math.abs((data[at + offset] ?? 0) - value) < 6);
      let noticeCount = 0;
      const noticeAt: string[] = [];
      let outlineCount = 0;
      let highlightCount = 0;
      for (let at = 0; at < data.length; at += 4) {
        // The notice sits in the bottom right corner (`src/recorder/notice.ts`); its colour is also the one of a
        // page's dark text, whose glyphs hold a few such pixels with some fonts, as the CI runner's do.
        const x = (at / 4) % bitmap.width;
        const y = Math.floor(at / 4 / bitmap.width);
        if (
          x >= bitmap.width - corner.width &&
          y >= bitmap.height - corner.height &&
          near(at, notice)
        ) {
          noticeCount += 1;
          if (noticeAt.length < 8) {
            noticeAt.push(`${String(x)},${String(y)}`);
          }
        }
        outlineCount += near(at, outline) ? 1 : 0;
        highlightCount += near(at, highlight) ? 1 : 0;
      }
      return {
        width: bitmap.width,
        height: bitmap.height,
        notice: noticeCount,
        noticeAt,
        outline: outlineCount,
        highlight: highlightCount,
      };
    },
    {
      url: dataUrl,
      notice: [...NOTICE_RGB],
      corner: NOTICE_CORNER,
      outline: [...OUTLINE_RGB],
      highlight: [...HIGHLIGHT_RGB],
    },
  );
}

const notice = (): Promise<string> =>
  page.evaluate(() => document.querySelector("[data-stepcapture-notice]")?.textContent ?? "");

const noticeIs = async (text: string): Promise<boolean> =>
  (await poll(async () => ((await notice()) === text ? true : null))) === true;

const picking = (): Promise<boolean> =>
  page.evaluate(
    (border) =>
      [...document.documentElement.children].some(
        (node) => node instanceof HTMLDivElement && node.style.borderColor === border,
      ),
    POINTING_BORDER,
  );

const frameState = (): Promise<string> =>
  page
    .frameLocator("#frame")
    .locator("#state")
    .textContent()
    .then((text) => text ?? "");

async function setSettings(settings: {
  readonly folder: string;
  readonly maskByDefault: boolean;
}): Promise<void> {
  await worker.evaluate(async (kept) => {
    await chrome.storage.local.set({ settings: { ...kept, imageFormat: "png" } });
  }, settings);
}

async function session(): Promise<Session | null> {
  return SessionSchema.nullable().parse(
    await worker.evaluate(
      async () => (await chrome.storage.local.get("session"))["session"] ?? null,
    ),
  );
}

const stepCount = async (): Promise<number> => (await session())?.steps.length ?? -1;

const cardRoot = join(downloads, ...CARD_FOLDER.split("/"));

/** The folder the card files landed in, both of them, under the settings' export folder. */
function savedCard(): Promise<string | null> {
  return poll(async () => {
    for (const folder of await readdir(cardRoot).catch((): string[] => [])) {
      const files = await readdir(join(cardRoot, folder)).catch((): string[] => []);
      if (
        folder.includes("element") &&
        files.includes("element.md") &&
        files.includes("element.png")
      ) {
        return join(cardRoot, folder);
      }
    }
    return null;
  });
}

/** Whether the page said where the card files landed, then clears them for the next card. */
async function saidSaved(folder: string | null): Promise<boolean> {
  const said =
    folder !== null &&
    (await noticeIs(`Copie impossible sur cette page. Fiche enregistrée dans ${folder}.`));
  if (folder !== null) {
    await rm(folder, { recursive: true });
  }
  return said;
}

try {
  await page.goto(`${origin}/page`);
  await page.fill("#pw", "secret-pw");
  await page.fill("#who", "Dupont");
  await page.evaluate(() => navigator.clipboard.writeText("before"));

  await pointToCopy();
  check("the shortcut's message puts the page in pointing mode", await picking());
  check("the page says which pointing is on", (await notice()) === COPY_PROMPT, await notice());
  await clickOn("#target");
  const clip = await clipboardOnce(({ text }) => text.startsWith("## Element"));
  const shown = await pixelsOf(clip?.image ?? null);
  const button = await page.locator("#target").boundingBox();
  check(
    "the card reaches the clipboard as text and as a PNG of the element with its surroundings, outlined",
    clip !== null &&
      clip.types.includes("text/plain") &&
      shown !== null &&
      button !== null &&
      shown.width >= button.width + 300 &&
      shown.width <= 960 &&
      shown.outline > 2 * (button.width + button.height) &&
      shown.highlight === 0,
    `${JSON.stringify(clip?.types)}, ${JSON.stringify(shown)}`,
  );
  const text = clip?.text ?? "";
  check(
    "the text reads as a card: the element, its page, its XPath candidates and its DOM",
    text.startsWith(`## Element: button "Archiver"\n\n- page: ${origin}/page · "Dossiers"\n`) &&
      text.includes('- target: role button · name "Archiver" · under "Dossiers"') &&
      /- xpath candidates[^\n]*\n {2}- `[^`]+` \(1, /u.test(text) &&
      text.includes("```html\n") &&
      !text.includes("- screenshot:"),
    text,
  );
  check(
    "the card places the element in its table row",
    text.includes('- in table "Dossiers en cours", row 2 of 2, column "Actions"') &&
      text.includes("N°: 2024-118 · Demandeur: Martin"),
    text,
  );
  check("the click is swallowed: the page does not react", (await page.textContent("#out")) === "");
  check("the page confirms the copy", await noticeIs(COPIED), await notice());
  check(
    "the injected UI stays out of the card",
    !text.includes(COPIED) && !text.includes("217, 72, 15") && !text.includes("Échap"),
    text,
  );

  await setSettings({ folder: "stepcapture", maskByDefault: false });
  await pointToCopy();
  await clickOn("#who");
  const shownValue = await clipboardOnce(({ text: card }) => card.includes('label "Nom"'));
  // Past the choosing click's gesture, which swallows a second click on the same spot.
  await Bun.sleep(800);
  await setSettings({ folder: "stepcapture", maskByDefault: true });
  await page.evaluate(() => navigator.clipboard.writeText("mask default"));
  await pointToCopy();
  await clickOn("#who");
  const maskedValue = await clipboardOnce(({ text: card }) => card.includes('label "Nom"'));
  check(
    "with no recording a card masks typed values as the settings' mask default says",
    shownValue?.text.includes("Dupont") === true &&
      maskedValue !== null &&
      maskedValue.text.includes("value `••••`") &&
      !maskedValue.text.includes("Dupont"),
    `${String(shownValue?.text)}\n${String(maskedValue?.text)}`,
  );
  await setSettings({ folder: "stepcapture", maskByDefault: false });

  await page.evaluate(() => navigator.clipboard.writeText("popup"));
  await popup.open();
  await popup.click("#copy");
  const fromPopup = await poll(async () => ((await picking()) ? true : null), 30);
  await clickOn("#target");
  const popupCard = await clipboardOnce(({ text: card }) => card.includes('button "Archiver"'));
  check(
    "the popup's button starts the copy pointing in the tab, with no recording",
    fromPopup === true && popupCard !== null,
    await notice(),
  );

  await pointToCopy();
  await clickOn("#corner");
  const corner = await clipboardOnce(({ text: card }) => card.includes('button "Coin"'));
  const cornerPixels = await pixelsOf(corner?.image ?? null);
  check(
    "a new pointing takes the message off before the capture: none in the image under it",
    cornerPixels !== null && cornerPixels.notice === 0,
    JSON.stringify(cornerPixels),
  );

  await pointToCopy();
  await clickOn("#target", 2);
  const doubled = await clipboardOnce(({ text: card }) => card.includes('button "Archiver"'));
  await Bun.sleep(800);
  check(
    "a double click while pointing reaches the page with neither click",
    doubled !== null && (await page.textContent("#out")) === "",
    await page.textContent("#out").then(String),
  );

  await pointToCopy();
  await clickOn("#nameless");
  const nameless = await clipboardOnce(({ text: card }) => card.includes("Libellé"));
  check(
    "an element without a name is headed by its visible text",
    nameless?.text.startsWith('## Element: span "Libellé sans rôle"\n') === true,
    nameless?.text.split("\n")[0],
  );

  await worker.evaluate(() => {
    const kept = chrome.tabs.captureVisibleTab;
    Object.assign(globalThis, { keptCapture: kept });
    chrome.tabs.captureVisibleTab = () => Promise.reject(new Error("capture refused for the test"));
  });
  await page.evaluate(() => navigator.clipboard.writeText("no image"));
  await pointToCopy();
  await clickOn("#target");
  const imageless = await clipboardOnce(({ text: card }) => card.startsWith("## Element"));
  check(
    "without a screenshot the text goes alone, and both the card and the page say why",
    imageless !== null &&
      !imageless.types.includes("image/png") &&
      imageless.text.includes("- screenshot: none (capture refused for the test)") &&
      (await noticeIs(
        "Élément copié, sans image (capture refused for the test). Collez-le dans votre conversation.",
      )),
    `${JSON.stringify(imageless?.types)} ${await notice()}`,
  );
  await worker.evaluate(() => {
    chrome.tabs.captureVisibleTab = (
      globalThis as unknown as { keptCapture: typeof chrome.tabs.captureVisibleTab }
    ).keptCapture;
  });

  await pointToCopy();
  await clickOn("#frame");
  const framed = await clipboardOnce(({ text: card }) => card.includes("iframe"));
  check(
    "a click over a frame gives the card of the frame and does not reach it",
    framed?.text.startsWith('## Element: iframe "Validation"\n') === true &&
      (await frameState()) === "",
    framed?.text.split("\n")[0],
  );

  await pointToCopy();
  await clickOn("#host");
  const shadowed = await clipboardOnce(({ text: card }) => card.includes('"Ombre"'));
  const shadowState = await page
    .frames()
    .find((frame) => frame.url().endsWith("/frame?shadow"))
    ?.locator("#state")
    .textContent();
  check(
    "a frame inside a shadow root is shielded the same way",
    shadowed?.text.startsWith('## Element: iframe "Ombre"\n') === true && shadowState === "",
    `${String(shadowed?.text.split("\n")[0])}; frame "${String(shadowState)}"; ${JSON.stringify(await page.locator("#host").boundingBox())} ${(await clipboard()).text.slice(0, 80)}`,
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
    document.querySelector("#out")?.replaceChildren();
  });
  await page.bringToFront();
  await popup.open();
  await popup.run("document.querySelector('#mask').checked = true, 1");
  await popup.start("Carte pendant un enregistrement");
  await popup.waitText("#summary", (summary) => summary.startsWith("En cours ·"));
  await page.bringToFront();
  const before = await poll(async () => ((await stepCount()) >= 1 ? stepCount() : null));
  await page.evaluate(() => navigator.clipboard.writeText("recording"));
  await pointToCopy();
  await clickOn("#target", 2);
  await clipboardOnce(({ text: card }) => card.includes('button "Archiver"'));
  await Bun.sleep(1500);
  check(
    "during a recording a card, double-clicked, adds no step",
    before !== null && (await stepCount()) === before,
    `${String(before)} then ${String(await stepCount())}`,
  );
  await pointToCopy();
  await clickOn("#who");
  const masked = await clipboardOnce(({ text: card }) => card.includes('label "Nom"'));
  check(
    "a recording that masks typed values masks them in the card",
    masked !== null && masked.text.includes("value `••••`") && !masked.text.includes("Dupont"),
    masked?.text,
  );

  await page.evaluate(() => navigator.clipboard.writeText("switch"));
  await tellTop({ type: "pick" });
  await tellTop({ type: "copy" });
  const switched = await notice();
  await clickOn("#target");
  const afterSwitch = await clipboardOnce(
    ({ text: card }) => card.includes('button "Archiver"') && card.includes("row 2"),
  );
  check(
    "the last shortcut pressed wins: an expected-result pointing gives way to a copy",
    switched === COPY_PROMPT && afterSwitch !== null && !(await expectCardOpen(page)),
    switched,
  );

  const beforeFrame = await stepCount();
  await tellTop({ type: "pick" });
  await clickOn("#frame");
  await answerExpected(page, "Le cadre de validation s'affiche");
  const expected = await poll(async () => {
    const step = (await session())?.steps[beforeFrame];
    return step === undefined ? null : step;
  });
  await Bun.sleep(1000);
  check(
    "pointing an expected result over a frame names the frame and records no click in it",
    expected?.kind === "expect" &&
      expected.target.description.name === "Validation" &&
      (await frameState()) === "" &&
      (await stepCount()) === beforeFrame + 1,
    `${JSON.stringify(expected?.target?.description)}, frame "${await frameState()}", steps ${String(beforeFrame)} then ${String(await stepCount())}`,
  );
  await page.evaluate(() => navigator.clipboard.writeText("before the step"));
  await pointToCopy();
  await clickOn("#who");
  await noticeIs(COPIED);
  await clickOn("#corner");
  const stepShot = await poll(async () => {
    const last = (await session())?.steps.at(-1);
    return last?.kind === "click" && last.shot !== null ? last.shot : null;
  });
  const stepImage =
    stepShot === null
      ? null
      : await worker.evaluate(
          async (key) => String((await chrome.storage.local.get(key))[key]),
          stepShot,
        );
  const stepPixels = await pixelsOf(stepImage);
  check(
    "a step recorded while the message shows has no message in its screenshot",
    stepPixels !== null && stepPixels.notice === 0,
    `${JSON.stringify(stepPixels)} ${JSON.stringify((await session())?.steps.slice(-2).map(({ kind, shot, shotError }) => ({ kind, shot, shotError })))}`,
  );

  const other = await context.newPage();
  await other.goto(`${origin}/page`);
  await other.fill("#who", "Martin");
  await other.bringToFront();
  await worker.evaluate(
    async ({ url }) => {
      const tabs = await chrome.tabs.query({ url: `${url}/*` });
      const tab = tabs.at(-1);
      if (tab?.id === undefined) {
        throw new Error("No second tab.");
      }
      await chrome.tabs.sendMessage(tab.id, { type: "copy" }, { frameId: 0 });
    },
    { url: origin },
  );
  await Bun.sleep(300);
  const box = await other.locator("#who").boundingBox();
  if (box !== null) {
    await other.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  const otherCard = await poll(async () => {
    const value = await other
      .evaluate(async () => (await navigator.clipboard.readText()) || "")
      .catch(() => "");
    return value.includes('label "Nom"') ? value : null;
  });
  check(
    "a card copied in another tab than the recorded one follows the recording's masking",
    otherCard !== null && otherCard.includes("value `••••`") && !otherCard.includes("Martin"),
    otherCard ?? "no card",
  );
  await other.close();
  await page.bringToFront();

  await setSettings({ folder: CARD_FOLDER, maskByDefault: false });
  await page.goto(`${origin}/refused`);
  await pointToCopy();
  await clickOn("#target");
  const refusedFolder = await savedCard();
  check(
    "a page that refuses the copy gets the card as files in the settings' export folder",
    refusedFolder !== null,
    "no folder",
  );
  check(
    "once both files landed, the page says the card went to the folder the browser wrote",
    await saidSaved(refusedFolder),
    await notice(),
  );

  const errorsBefore = pageErrors.length;
  await page.goto(`${insecure}/page`);
  await pointToCopy();
  await clickOn("#target");
  const insecureFolder = await savedCard();
  await Bun.sleep(500);
  check(
    "an http page, not a secure context, gets the card as files, with no error in the page",
    (await saidSaved(insecureFolder)) && pageErrors.length === errorsBefore,
    `${String(insecureFolder)}; ${JSON.stringify(pageErrors.slice(errorsBefore))}`,
  );
  const target = {
    description: {
      tag: "p",
      role: "",
      name: "",
      label: "",
      text: "",
      heading: "",
      openingTag: "<p>",
    },
    xpaths: [],
    block: { container: "<p>", html: "<p></p>" },
    context: [],
    state: { text: "", value: null, checked: null, disabled: false, visible: true },
  };
  const card = { url: origin, title: "", target };
  await page.bringToFront();
  await popup.open();
  const refusals = await popup.run(
    `Promise.all([
      chrome.runtime.sendMessage(${JSON.stringify({ type: "card", card, box: { left: 0, top: 0, width: 10, height: 10, viewportWidth: 100 } })}),
      chrome.runtime.sendMessage(${JSON.stringify({ type: "save-card", card, image: null, imageError: "none" })}),
    ]).then((replies) => replies.map((reply) => reply.ok ? "answered" : reply.error))`,
  );
  check(
    "a card or its files are refused to anything but the top frame of a tab",
    JSON.stringify(refusals) ===
      JSON.stringify([
        "Only the top frame of a tab asks for an element card.",
        "Only the top frame of a tab asks for an element card.",
      ]),
    JSON.stringify(refusals),
  );
  check(
    "the user's real Downloads folder is untouched",
    (await realDownloads()) === realDownloadsBefore,
  );
} finally {
  await context.close();
  await server.stop(true);
  await rm(launched.profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
