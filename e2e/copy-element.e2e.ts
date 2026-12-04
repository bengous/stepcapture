#!/usr/bin/env bun
// The element card in Playwright's Chromium: everything after `Alt+Shift+F`, which Playwright cannot press, so the
// test sends the page the message the command sends (`runShortcut` in src/shortcuts.ts; the key itself is
// e2e/live-check.ts). A native click chooses the element; the clipboard is read back in the page.
// Usage: bun run test:e2e
import { readdir, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { SessionSchema } from "../src/session.ts";
import type { Session } from "../src/session.ts";
import { launch, popupDriver } from "./kit.ts";

const COPIED = "Élément copié. Collez-le dans votre conversation.";
const CARD_FOLDER = "recette/cartes";
const COPY_PROMPT = "Stepcapture : cliquez sur l'élément à copier (Échap pour annuler).";
const NOTICE_RGB = [0x1d, 0x27, 0x33] as const;
const OUTLINE_RGB = [0xe0, 0x31, 0x31] as const;
const HIGHLIGHT_RGB = [0xd9, 0x48, 0x0f] as const;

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

// The three kinds of modal that sit in the browser's top layer, above any z-index. Angular CDK's overlay as its
// `createOverlayRef` and `GlobalPositionStrategy` build a dialog (@angular/cdk 22): a `popover="manual"` host in the
// overlay container, shown with `showPopover()`, its backdrop inside it. A native `<dialog>` opened with `showModal()`,
// which makes the rest of the document inert. A popover of the page.
// A table and a form field as an Angular application of material.angular.dev renders them: component hosts, Angular's
// encapsulation attributes and empty comments, Material's long class lists, a table larger than a card's block.
const ELEMENTS = ["Hydrogen", "Helium", "Lithium", "Beryllium", "Boron", "Carbon", "Nitrogen"];
const cell = (column: string, text: string): string =>
  `<td _ngcontent-ng-c1627662481="" mat-cell="" class="mat-mdc-cell mdc-data-table__cell cdk-cell cdk-column-${column} mat-column-${column}" role="cell"> ${text} </td>`;
const MATERIAL_ROWS = Array.from({ length: 3 }, () => ELEMENTS)
  .flat()
  .map(
    (name, index) =>
      `<tr _ngcontent-ng-c1627662481="" role="row" mat-row="" class="mat-mdc-row mdc-data-table__row cdk-row">${cell("position", String(index + 1))}${cell("name", `${name} ${String(index + 1)}`)}${cell("weight", (index * 1.7).toFixed(3))}<!----></tr><!---->`,
  )
  .join("");
const MATERIAL = `<!doctype html><html lang="fr"><head><title>Éléments</title><style>table { border-collapse: collapse }</style></head><body>
<material-docs-app ng-version="22.3.2"><main id="content" class="docs-app-content" data-dashlane-rid="4f2a91">
<example-viewer><div class="docs-example-viewer-body"><table-basic-example _nghost-ng-c1627662481="">
<table _ngcontent-ng-c1627662481="" mat-table="" class="mat-mdc-table mdc-data-table__table cdk-table mat-elevation-z8" role="table"><thead role="rowgroup"><tr role="row" mat-header-row="" class="mat-mdc-header-row mdc-data-table__header-row cdk-header-row"><th role="columnheader" class="mat-mdc-header-cell mdc-data-table__header-cell cdk-header-cell cdk-column-position mat-column-position">No.</th><th role="columnheader" class="mat-mdc-header-cell mdc-data-table__header-cell cdk-header-cell cdk-column-name mat-column-name">Name</th><th role="columnheader" class="mat-mdc-header-cell mdc-data-table__header-cell cdk-header-cell cdk-column-weight mat-column-weight">Weight</th></tr></thead><tbody role="rowgroup" class="mdc-data-table__content">${MATERIAL_ROWS}</tbody></table>
<script>document.title = 'Éléments';</script></table-basic-example></div></example-viewer>
<example-viewer><div class="docs-example-viewer-body"><form-field-example _nghost-ng-c959109116=""><mat-form-field _ngcontent-ng-c959109116="" class="mat-mdc-form-field mat-mdc-form-field-type-mat-input mat-form-field-appearance-fill mat-primary mat-form-field-hide-placeholder"><!----><div class="mat-mdc-form-field-infix"><label class="mdc-floating-label mat-mdc-floating-label" id="mat-mdc-form-field-label-8" for="mat-input-5"><mat-label _ngcontent-ng-c959109116="">Code d'accès</mat-label></label><!----><input _ngcontent-ng-c959109116="" matinput="" type="password" value="valeur-du-code" class="mat-mdc-input-element mdc-text-field__input" id="mat-input-5"></div></mat-form-field></form-field-example></div></example-viewer>
</main></material-docs-app></body></html>`;

const MODALS = `<!doctype html><html lang="fr"><head><title>Fenêtres</title><style>
.cdk-overlay-container { position: fixed; z-index: 1000; pointer-events: none; top: 0; left: 0; width: 100%; height: 100% }
.cdk-overlay-popover { background: none; border: none; padding: 0; outline: 0; overflow: visible; position: fixed; pointer-events: none; width: 100%; height: 100%; inset: auto; top: 0; left: 0 }
.cdk-overlay-popover::backdrop { display: none }
.cdk-global-overlay-wrapper { display: flex; justify-content: center; align-items: center }
.cdk-overlay-popover .cdk-overlay-backdrop { position: fixed; inset: 0; pointer-events: auto; background: rgba(0,0,0,.32) }
.cdk-overlay-pane { position: relative; z-index: 1000; pointer-events: auto; display: flex }
.mat-mdc-dialog-surface { background: #fff; padding: 20px 24px; min-width: 320px }
dialog::backdrop { background: rgba(0,0,0,.4) }
</style></head><body>
<h1>Dossier 2024-118</h1>
<button type="button" id="open-material">Supprimer…</button> <button type="button" id="open-native">Clore…</button> <button type="button" id="open-popover">Filtres</button>
<p id="out"></p>
<dialog id="native" aria-labelledby="native-title"><h2 id="native-title">Clore le dossier</h2><button type="button" class="act" id="in-native">Clore</button></dialog>
<div popover id="panel" role="dialog" aria-label="Filtres"><button type="button" class="act" id="in-popover">Appliquer</button></div>
<script>
document.querySelector('#open-material').addEventListener('click', () => {
  const container = document.createElement('div');
  container.className = 'cdk-overlay-container';
  container.innerHTML = '<div popover="manual" class="cdk-overlay-popover cdk-global-overlay-wrapper" dir="ltr"><div class="cdk-overlay-backdrop cdk-overlay-dark-backdrop cdk-overlay-backdrop-showing"></div><div id="cdk-overlay-0" class="cdk-overlay-pane mat-mdc-dialog-panel"><mat-dialog-container tabindex="-1" class="mat-mdc-dialog-container mdc-dialog cdk-dialog-container" id="mat-mdc-dialog-0" role="dialog" aria-modal="true" aria-labelledby="mat-mdc-dialog-title-0"><div class="mat-mdc-dialog-inner-container mdc-dialog__container"><div class="mat-mdc-dialog-surface mdc-dialog__surface"><h2 mat-dialog-title class="mat-mdc-dialog-title mdc-dialog__title" id="mat-mdc-dialog-title-0">Supprimer le dossier</h2><mat-dialog-actions class="mat-mdc-dialog-actions mdc-dialog__actions"><button type="button" mat-button class="act mdc-button" id="in-material">Supprimer</button></mat-dialog-actions></div></div></mat-dialog-container></div></div>';
  document.body.append(container);
  container.querySelector('[popover]').showPopover();
});
document.querySelector('#open-native').addEventListener('click', () => document.querySelector('#native').showModal());
document.querySelector('#open-popover').addEventListener('click', () => document.querySelector('#panel').showPopover());
document.addEventListener('click', (event) => { if (event.target.matches('.act')) document.querySelector('#out').textContent += event.target.textContent; });
</script>
</body></html>`;

const server = Bun.serve({
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
    if (pathname === "/refused") {
      headers["permissions-policy"] = "clipboard-write=()";
    }
    const pages: Readonly<Record<string, string>> = {
      "/frame": FRAME,
      "/modals": MODALS,
      "/material": MATERIAL,
    };
    return new Response(pages[pathname] ?? PAGE, { headers });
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
}

/** An image's size, and how many of its pixels have the notice's colour and the outline's. */
function pixelsOf(dataUrl: string | null): Promise<Pixels | null> {
  if (dataUrl === null) {
    return Promise.resolve(null);
  }
  return page.evaluate(
    async ({ url, notice, outline, highlight }) => {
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
      let outlineCount = 0;
      let highlightCount = 0;
      for (let at = 0; at < data.length; at += 4) {
        noticeCount += near(at, notice) ? 1 : 0;
        outlineCount += near(at, outline) ? 1 : 0;
        highlightCount += near(at, highlight) ? 1 : 0;
      }
      return {
        width: bitmap.width,
        height: bitmap.height,
        notice: noticeCount,
        outline: outlineCount,
        highlight: highlightCount,
      };
    },
    {
      url: dataUrl,
      notice: [...NOTICE_RGB],
      outline: [...OUTLINE_RGB],
      highlight: [...HIGHLIGHT_RGB],
    },
  );
}

/** What the page shows in `box`, as pixels of the notice's, the outline's and the highlight's colours. */
async function shownIn(box: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}): Promise<Pixels | null> {
  const png = await page.screenshot({ clip: box });
  return pixelsOf(`data:image/png;base64,${png.toString("base64")}`);
}

/** How many pixels of the highlight's colour show over the element once the pointer is on it. */
async function highlightOver(selector: string): Promise<number> {
  const { x, y } = await centreOf(selector);
  await page.mouse.move(x, y);
  await Bun.sleep(100);
  const box = await page.locator(selector).boundingBox();
  // The highlight's border lies outside the element's box.
  const around =
    box === null
      ? null
      : { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 };
  return around === null ? 0 : ((await shownIn(around))?.highlight ?? 0);
}

/** How many pixels of the notice's colour show where the notice is. */
async function noticeShown(): Promise<number> {
  const box = await page.evaluate(() => {
    const shown = document.querySelector("[data-stepcapture-notice]")?.getBoundingClientRect();
    return shown === undefined
      ? null
      : { x: shown.x, y: shown.y, width: shown.width, height: shown.height };
  });
  return box === null ? 0 : ((await shownIn(box))?.notice ?? 0);
}

const notice = (): Promise<string> =>
  page.evaluate(() => document.querySelector("[data-stepcapture-notice]")?.textContent ?? "");

const noticeIs = async (text: string): Promise<boolean> =>
  (await poll(async () => ((await notice()) === text ? true : null))) === true;

const picking = (): Promise<boolean> =>
  page.evaluate(() =>
    [...document.documentElement.children].some(
      (node) => node instanceof HTMLDivElement && node.style.borderColor === "rgb(217, 72, 15)",
    ),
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
  await page.goto(`${origin}/material`);
  await page.evaluate(() => navigator.clipboard.writeText("material"));
  await pointToCopy();
  await clickOn('td:text-is("Lithium 3")');
  const tableCard =
    (await clipboardOnce(({ text: card }) => card.startsWith('## Element: cell "Lithium 3"')))
      ?.text ?? "";
  const tableHtml = tableCard.slice(tableCard.indexOf("```html\n"));
  check(
    "a card gives a table cell's HTML inside the elements around it up to body: the component that scopes it, the header row and the nearest rows",
    tableHtml.startsWith(
      '```html\n<material-docs-app ng-version="22.3.2"><main id="content" class="docs-app-content"><example-viewer><div class="docs-example-viewer-body"><table-basic-example><table mat-table="" class="mat-mdc-table mdc-data-table__table cdk-table mat-elevation-z8" role="table"><thead role="rowgroup">',
    ) &&
      tableHtml.includes(
        'mat-column-name" role="cell" data-stepcapture-target=""> Lithium 3 </td>',
      ) &&
      tableHtml.includes(" Helium 2 ") &&
      tableHtml.includes(" Beryllium 4 ") &&
      /<!-- \d+ elements left out --><\/tbody><\/table><\/table-basic-example>/u.test(tableHtml) &&
      tableHtml.endsWith("</main></material-docs-app>\n```\n"),
    tableCard,
  );
  check(
    "a card's HTML keeps Material's classes whole, leaves out Angular's encapsulation attributes, empty comments, scripts, styles and another extension's attributes, masks a password near it, and stays under 12 000 characters",
    tableHtml.includes(
      'class="mat-mdc-cell mdc-data-table__cell cdk-cell cdk-column-position mat-column-position"',
    ) &&
      !/_ngcontent|_nghost|<!---->|<script|<style|dashlane|valeur-du-code/u.test(tableHtml) &&
      tableCard.length < 12_000,
    `${String(tableCard.length)} characters\n${tableHtml}`,
  );
  await pointToCopy();
  await clickOn("#mat-input-5");
  const passwordCard =
    (await clipboardOnce(({ text: card }) => card.includes("Code d'accès")))?.text ?? "";
  check(
    "a password field's card masks its value in its HTML",
    passwordCard.includes('type="password" value="••••"') &&
      !passwordCard.includes("valeur-du-code"),
    passwordCard,
  );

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
    document.querySelector("#out")!.textContent = "";
  });
  await page.bringToFront();
  await popup.open();
  await popup.run("document.querySelector('#mask').checked = true, 1");
  await popup.start("Carte pendant un enregistrement");
  await popup.waitText("#summary", (summary) => summary.startsWith("Enregistre ·"));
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
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await clickOn("#target");
  const afterSwitch = await clipboardOnce(
    ({ text: card }) => card.includes('button "Archiver"') && card.includes("row 2"),
  );
  check(
    "the last shortcut pressed wins: an expected-result pointing gives way to a copy",
    switched === COPY_PROMPT && afterSwitch !== null && dialogs.length === 0,
    `${switched}; dialogs ${JSON.stringify(dialogs)}`,
  );

  const beforeFrame = await stepCount();
  await tellTop({ type: "pick" });
  await clickOn("#frame");
  await poll(() => Promise.resolve(dialogs.length > 0 ? true : null));
  await Bun.sleep(1000);
  check(
    "pointing an expected result over a frame names the frame and records no click in it",
    dialogs.at(-1) === "Résultat attendu pour Validation :" &&
      (await frameState()) === "" &&
      (await stepCount()) === beforeFrame,
    `${JSON.stringify(dialogs)}, frame "${await frameState()}", steps ${String(beforeFrame)} then ${String(await stepCount())}`,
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

  const modals = [
    {
      kind: "an Angular Material dialog, a popover of the CDK overlay",
      opener: "#open-material",
      inside: "#in-material",
      name: "Supprimer",
      dialog: '- in dialog "Supprimer le dossier"',
    },
    {
      kind: "a native modal dialog",
      opener: "#open-native",
      inside: "#in-native",
      name: "Clore",
      dialog: '- in dialog "Clore le dossier"',
    },
    {
      kind: "a popover",
      opener: "#open-popover",
      inside: "#in-popover",
      name: "Appliquer",
      dialog: '- in dialog "Filtres"',
    },
  ] as const;
  for (const modal of modals) {
    await page.goto(`${origin}/modals`);
    await page.click(modal.opener);
    await page.locator(modal.inside).waitFor();
    await clickOn(modal.inside);
    const recorded = await poll(async () => {
      const last = (await session())?.steps.at(-1);
      return last?.kind === "click" && last.target.description.name === modal.name ? last : null;
    });
    check(
      `a click inside ${modal.kind} is recorded as a step in its dialog`,
      recorded?.target.context[0]?.kind === "dialog",
      JSON.stringify(recorded?.target.context),
    );
    const clicked = await page.textContent("#out");
    await page.evaluate(() => navigator.clipboard.writeText("modal"));
    await pointToCopy();
    const copyLit = await highlightOver(modal.inside);
    const prompted = await noticeShown();
    await clickOn(modal.inside);
    const modalCard = await clipboardOnce(({ text: card }) =>
      card.startsWith(`## Element: button "${modal.name}"`),
    );
    check(
      `the highlight and the prompt show above ${modal.kind}`,
      copyLit > 200 && prompted > 1000,
      `highlight ${String(copyLit)} px, notice ${String(prompted)} px`,
    );
    check(
      `the copy pointing chooses an element inside ${modal.kind}, which gets no click`,
      modalCard?.text.includes(`\n${modal.dialog}\n`) === true &&
        (await page.textContent("#out")) === clicked,
      `${String(modalCard?.text)}\n#out: ${String(await page.textContent("#out"))}`,
    );
    await Bun.sleep(800);
    await tellTop({ type: "pick" });
    const expectLit = await highlightOver(modal.inside);
    await clickOn(modal.inside);
    const asked = `Résultat attendu pour ${modal.name} :`;
    await poll(() => Promise.resolve(dialogs.at(-1) === asked ? true : null), 30);
    check(
      `the expected-result pointing shows its highlight above ${modal.kind} and asks about the element in it`,
      expectLit > 200 && dialogs.at(-1) === asked,
      `highlight ${String(expectLit)} px; ${JSON.stringify(dialogs.at(-1))}`,
    );
  }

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
