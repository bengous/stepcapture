// What the end-to-end check and the demo recording share: a local application to test, Chromium with the unpacked
// extension, and a driver for the toolbar popup, which Playwright does not see as a page.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium } from "playwright";
import type { BrowserContext, Page, Worker } from "playwright";
import { z } from "zod";

import { readZip } from "../scripts/read-zip.ts";
import { pageEventTypes } from "../src/recorder/page-events.ts";
import { PAGE } from "../src/theme/palette.ts";
import { DOSSIER, SIGN_IN } from "./material-app.ts";

const BrowserVersion = z.object({ webSocketDebuggerUrl: z.string() });
const Targets = z.array(z.object({ url: z.string(), webSocketDebuggerUrl: z.string().optional() }));
const DevtoolsReply = z.object({
  error: z.object({ message: z.string() }).optional(),
  result: z
    .object({
      result: z.object({ value: z.unknown().optional() }).optional(),
      data: z.string().optional(),
      exceptionDetails: z.object({ text: z.string() }).optional(),
    })
    .optional(),
});

const STYLE = `<style>
body { font: 15px/1.5 system-ui, sans-serif; margin: 0; background: #f4f6f8; color: #1d2733 }
header { background: #1f4e79; color: #fff; padding: 12px 24px; font-weight: 600 }
main { max-width: 720px; margin: 24px auto; display: grid; gap: 16px }
.card { background: #fff; border-radius: 8px; padding: 16px 20px; box-shadow: 0 1px 3px rgba(0,0,0,.12) }
.card h6 { font-size: 15px; margin: 0 0 12px }
.row { display: grid; grid-template-columns: 160px 1fr; align-items: center; margin-bottom: 10px }
input, select, textarea { font: inherit; padding: 6px 8px; border: 1px solid #b8c2cc; border-radius: 4px }
button { font: inherit; padding: 8px 16px; border: 0; border-radius: 4px; background: #1f4e79; color: #fff; cursor: pointer }
.toast { background: #2b8a3e; color: #fff; padding: 12px 16px; border-radius: 6px }
iframe { width: 100%; height: 90px; border: 1px dashed #b8c2cc; border-radius: 6px }
</style>`;

const FORM = `<!doctype html><html lang="fr"><head><title>Ajouter un employé</title>${STYLE}</head><body>
<header>Gestion du personnel · Ajouter un employé</header>
<main>
  <div class="card"><h6>Recherche rapide</h6>
    <form action="/form" method="get"><div class="row"><label for="q">Recherche</label><input id="q" name="q" placeholder="Nom ou matricule"></div></form>
  </div>
  <div class="card"><h6>Informations personnelles</h6>
    <form action="/done" method="post">
      <div class="row"><label for="mat-input-3">Nom</label><input id="mat-input-3" name="lastName"></div>
      <div class="row"><label for="canton">Canton</label><select id="canton" name="canton"><option>Genève</option><option>Valais</option><option>Fribourg</option></select></div>
      <div class="row"><span></span><label><input type="checkbox" name="actif"> Actif</label></div>
      <div class="row"><label for="pw">Mot de passe</label><input id="pw" type="password" name="pw"></div>
      <div class="row"><span></span><button type="submit">Enregistrer</button></div>
    </form>
  </div>
  <div class="card"><h6>Validation du responsable</h6><iframe src="/frame" title="Validation"></iframe></div>
  <div class="card"><h6>Autre section</h6><button type="button">Enregistrer</button></div>
</main></body></html>`;

/**
 * The frame of the form page. By its title, never by `iframe` alone: a second frame was seen on that page in a shown
 * Chromium (`iframe[name="votingFrame"]`, which nothing here writes), and a locator that matches two elements throws.
 */
export const VALIDATION_FRAME = 'iframe[title="Validation"]';

/** A `#rrggbb` colour of the theme as its three channels. */
export const rgbOf = (hex: string): readonly number[] =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** The border of the highlight that follows the pointer while pointing, as a page reads its style back. */
export const POINTING_BORDER = `rgb(${rgbOf(PAGE.pointBorder).join(", ")})`;

/** Whether the card that asks an expected result is open in `page` (`src/recorder/expect-card.ts`). */
export const expectCardOpen = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.querySelector("stepcapture-expect") !== null);

/**
 * Answers the card that asks an expected result once it opens in `page`: types `note` and Enter, or Esc when `null`.
 * The card takes the keyboard as it opens, as the tester's keys would reach it.
 */
export async function answerExpected(page: Page, note: string | null): Promise<void> {
  for (let tried = 0; tried < 50 && !(await expectCardOpen(page)); tried += 1) {
    await Bun.sleep(100);
  }
  if (note === null) {
    await page.keyboard.press("Escape");
  } else {
    await page.keyboard.type(note);
    await page.keyboard.press("Enter");
  }
}

/**
 * Event types an element can be the target of that have no `on…` handler, written apart from the guard's own list so
 * that a type dropped there is heard here.
 */
const UNNAMED_EVENTS = [
  "textInput",
  "focusin",
  "focusout",
  "DOMActivate",
  "DOMFocusIn",
  "DOMFocusOut",
  "compositionstart",
  "compositionupdate",
  "compositionend",
];

/**
 * Has `page` listen as its own script would, capturing on its window, its document and its root, to every type of event
 * an element can be the target of (`pageEventTypes`, and `UNNAMED_EVENTS`); `heardByPage` gives what it
 * heard since, each type with the text it carried.
 */
export async function listenAsPage(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    const heard = [];
    globalThis.stepcaptureHeard = heard;
    for (const type of new Set([...(${pageEventTypes.toString()})([HTMLElement.prototype]), ...${JSON.stringify(UNNAMED_EVENTS)}])) {
      for (const target of [window, document, document.documentElement]) {
        target.addEventListener(type, (event) => {
          heard.push(event.data ? type + ":" + event.data : type);
        }, true);
      }
    }
  })()`);
}

export const heardByPage = (page: Page): Promise<string[]> =>
  page.evaluate(() => [
    ...new Set(
      (globalThis as unknown as { stepcaptureHeard: string[] }).stepcaptureHeard.splice(0),
    ),
  ]);

const FRAME = `<!doctype html><html lang="fr"><head><title>Validation</title>${STYLE}</head><body style="background:#fff;padding:12px">
<button type="button" id="confirm">Confirmer la validation</button> <span id="state"></span>
<script>document.querySelector('#confirm').addEventListener('click', () => { document.querySelector('#state').textContent = 'Validé'; });</script>
</body></html>`;

const DONE = `<!doctype html><html lang="fr"><head><title>Employé</title>${STYLE}</head><body>
<header>Gestion du personnel · Fiche employé</header>
<main><div class="toast" role="status">Employé créé avec succès</div>
<div class="card"><table><caption>Dossiers en cours</caption>
<thead><tr><th>N°</th><th>Demandeur</th><th>Statut</th><th colspan="2">Actions</th></tr></thead>
<tbody><tr><td>2024-117</td><td>Dubois</td><td>Clos</td><td><button type="button">Voir</button></td><td><button type="button">Archiver</button></td></tr>
<tr><td>2024-118</td><td>Martin</td><td><span class="badge">En attente</span><span style="display:none">interne</span></td><td><button type="button">Voir</button></td><td><button type="button">Archiver</button></td></tr>
<tr><td>2024-119</td><td>Rochat</td><td>Ouvert</td><td><button type="button">Voir</button></td><td><button type="button">Archiver</button></td></tr></tbody>
<tfoot><tr><td colspan="5">3 dossiers</td></tr></tfoot></table></div>
<div class="card"><h6 id="archives">Archives</h6><div role="grid" aria-labelledby="archives" aria-rowcount="201">
<div role="row" aria-rowindex="1"><span role="columnheader" aria-colindex="1">N°</span> <span role="columnheader" aria-colindex="4">Statut</span></div>
<div role="row" aria-rowindex="57"><div role="presentation"><span role="gridcell" aria-colindex="1">2023-056</span> <span role="gridcell" aria-colindex="4"><button type="button" class="archived">Archivé</button></span></div></div>
</div></div>
<div class="card"><h6>Suite</h6><a href="/form">Retour au formulaire</a></div></main></body></html>`;

const LATE = `<!doctype html><html lang="fr"><head><title>Chargement</title>${STYLE}</head><body>
<header>Gestion du personnel · Chargement</header>
<main><div class="card" id="slot"><h6>Résultats</h6></div></main>
<div class="card"><div role="status" id="msg">Chargement</div></div>
<script>setTimeout(() => {
  document.querySelector('#slot').insertAdjacentHTML('beforeend', '<button type="button" id="late">Afficher</button>');
  document.querySelector('#late').addEventListener('click', () => setTimeout(() => { document.querySelector('#msg').textContent = 'Terminé'; }, 600));
}, 600);</script>
</body></html>`;

const CONTROLS = `<!doctype html><html lang="fr"><head><title>Contrôles</title>${STYLE}</head><body>
<header>Gestion du personnel · Contrôles</header>
<main><div class="card"><h6>Contrôles</h6>
  <div class="row"><span></span><button type="button" id="remove">Supprimer</button></div>
  <div class="row"><span></span><span id="out"></span></div>
  <div class="row"><label for="doc">Pièce jointe</label><input id="doc" type="file"></div>
  <div class="row"><label for="region">Région</label><select id="region"><option label="GE">Genève</option><option label="VS">Valais</option></select></div>
  <div class="row"><label for="langs">Langues</label><select id="langs" multiple><option selected>Français</option><option selected>Allemand</option></select></div>
</div></main>
<script>document.querySelector('#remove').addEventListener('click', () => { if (confirm('Supprimer ?')) { document.querySelector('#out').textContent = 'Supprimé'; } });</script>
</body></html>`;

// A web component whose open shadow root holds a list and a popup listbox with its trigger, inside a dialog of the page,
// under a heading of the page, another heading after it; an icon drawn in SVG in an element with no role, a chart
// drawn in SVG, a chip whose × is an SVG icon beside its label, a small rating whose stars are the parts of one SVG, an
// icon alone at the start of a wide block, and an icon whose strokes meet.
const SHADOW = `<!doctype html><html lang="fr"><head><title>Réglages</title>${STYLE}</head><body>
<main><div class="card" role="dialog" aria-label="Réglages"><h2>Préférences</h2><app-preferences></app-preferences></div>
<div class="card"><h2>Historique</h2><span id="edit-record-2" title="Modifier"><svg viewBox="0 0 10 10" width="24" height="24"><path d="M0 0h10v10H0z"></path></svg></span>
<div id="chart"><svg width="300" height="120"><rect x="20" y="20" width="60" height="100" fill="#4a7"></rect><rect x="120" y="50" width="60" height="70" fill="#47a"></rect></svg></div>
<span class="chip">Lausanne <svg viewBox="0 0 10 10" width="12" height="12"><path d="M0 0L10 10M10 0L0 10" stroke="#000"></path></svg></span>
<span id="rating"><svg viewBox="0 0 60 12" width="60" height="12"><path d="M0 0h10v12H0z"></path><path d="M12 0h10v12H12z"></path><path d="M24 0h10v12H24z"></path><path d="M36 0h10v12H36z"></path><path d="M48 0h10v12H48z"></path></svg></span>
<div id="wide"><svg class="del" viewBox="0 0 10 10" width="20" height="20" onclick="this.dataset.done = '1'"><path d="M0 0h10v10H0z"></path></svg></div>
<span id="bin" title="Supprimer"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#000" stroke-width="2"><path d="M3 6h18"></path><path d="M5 6v14h14V6"></path><path d="M10 11v6M14 11v6"></path></svg></span></div></main>
<script>
customElements.define('app-preferences', class extends HTMLElement {
  connectedCallback() {
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<ul aria-label="Favoris"><li>Rapport annuel <button>Ouvrir</button></li><li>Budget <button>Ouvrir</button></li></ul>'
      + '<button id="lang" aria-haspopup="listbox" aria-controls="langs" aria-expanded="false">Langue</button>'
      + '<div role="listbox" id="langs" hidden><div role="option">Français</div><div role="option">Deutsch</div></div>';
    const trigger = root.querySelector('#lang');
    const panel = root.querySelector('#langs');
    trigger.addEventListener('click', () => { panel.hidden = false; trigger.setAttribute('aria-expanded', 'true'); });
    panel.addEventListener('click', () => { panel.hidden = true; trigger.setAttribute('aria-expanded', 'false'); });
  }
});
</script>
</body></html>`;

// Fields that show a value wherever a screenshot can catch one: in the page, a text area, a select, an editable
// element, a list scrolled so that a field sits half out of it, a password the page shows in clear, a frame of the
// same origin and one of another (the same server reached as localhost), and a dialog over a dimmed page; and the
// page's text repeating the name in a greeting and the password in a debug line.
const MASKED = `<!doctype html><html lang="fr"><head><title>Saisie</title>${STYLE}</head><body>
<header>Gestion du personnel · Saisie</header>
<main>
  <div class="card"><h6>Identité</h6>
    <div class="row"><label for="nom">Nom</label><input id="nom"></div>
    <div class="row"><label for="note">Note</label><textarea id="note" rows="2"></textarea></div>
    <div class="row"><label for="canton">Canton</label><select id="canton"><option>Genève</option><option>Valais</option></select></div>
    <div class="row"><span>Remarque</span><div id="remark" contenteditable="true" role="textbox" aria-label="Remarque" style="border:1px solid #b8c2cc;padding:6px;min-height:24px"></div></div>
    <div class="row"><label for="pw">Mot de passe</label><span><input id="pw" type="password"> <button type="button" id="show">Afficher</button></span></div>
    <p id="echo">Bonjour</p><p id="debug"></p>
  </div>
  <div class="card"><h6 id="list-heading" style="margin:0">Liste</h6>
    <div id="scroller" style="height:80px;overflow:auto;border:1px solid #b8c2cc"><div style="height:60px"></div><input id="inner" aria-label="Dans la liste"><div style="height:200px"></div></div>
  </div>
  <div class="card"><h6>Cadres</h6><iframe id="same" src="/masked-frame" title="Même origine"></iframe><iframe id="other" title="Autre origine"></iframe><iframe id="scaled" src="/masked-frame" title="Réduit" style="transform:scale(0.8);transform-origin:0 0"></iframe></div>
  <div class="card"><button type="button" id="done">Terminer</button> <button type="button" id="open">Ouvrir le dialogue</button></div>
</main>
<div id="backdrop" hidden style="position:fixed;inset:0;background:rgba(0,0,0,.35)">
  <div role="dialog" aria-label="Confirmation" style="position:absolute;top:24px;right:24px;width:320px;background:#fff;border-radius:8px;padding:16px">
    <label for="reason">Motif</label> <input id="reason"> <button type="button" id="ok">Valider</button>
  </div>
</div>
<script>
document.querySelector('#other').src = location.protocol + '//localhost:' + location.port + '/masked-frame';
document.querySelector('#show').addEventListener('click', () => { document.querySelector('#pw').type = 'text'; });
document.querySelector('#open').addEventListener('click', () => { document.querySelector('#backdrop').hidden = false; });
document.querySelector('#nom').addEventListener('input', (event) => { document.querySelector('#echo').textContent = 'Bonjour ' + event.target.value + ' !'; });
document.querySelector('#pw').addEventListener('input', (event) => { document.querySelector('#debug').textContent = 'debug: pw=' + event.target.value; });
</script>
</body></html>`;

const MASKED_FRAME = `<!doctype html><html lang="fr"><head><title>Code</title>${STYLE}</head><body style="background:#fff;padding:8px">
<label for="code">Code</label> <input id="code"><br>
<label for="tag">Étiquette</label> <input id="tag" size="8"> <span id="tags"></span>
<script>
document.querySelector('#tag').addEventListener('keydown', (event) => {
  const field = event.target;
  if (event.key === 'Enter' && field.value !== '') {
    event.preventDefault();
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = field.value;
    document.querySelector('#tags').append(chip);
    field.value = '';
  }
});
</script>
</body></html>`;

// Frames drawn at another size than their document, each beside a chip the frame's page made of what was typed in
// it: enlarged by CSS `zoom` on the frame, on an ancestor, by a transform, and a frame of another origin zoomed. Then a
// scaled frame and a frame drawn as is in a list the page scrolls as Tab leaves a field, and a frame of the same origin inside a scaled one,
// whose field the page fills and the top page repeats.
const DRAWN = `<!doctype html><html lang="fr"><head><title>Cadres dessinés</title>${STYLE}</head><body>
<header>Gestion du personnel · Cadres dessinés</header>
<main>
  <div class="card"><h6>Imbriqué</h6>
    <iframe id="scaled-nest" src="/masked-nest" title="Réduit imbriqué" style="height:60px;transform:scale(0.8);transform-origin:0 0"></iframe>
    <p id="nest-echo" style="margin:0">Pre-Imbrique-6060</p>
    <button type="button" id="done">Terminer</button>
  </div>
  <div class="card" style="display:grid;grid-template-columns:repeat(2,580px);gap:8px;margin:0 -240px"><h6 style="grid-column:1/3">Agrandis</h6>
    <iframe id="zoomed" src="/masked-frame" title="Zoom" style="width:380px;zoom:1.5"></iframe>
    <div style="zoom:1.5"><iframe id="zoomed-around" src="/masked-frame" title="Zoom autour" style="width:380px"></iframe></div>
    <div style="height:135px"><iframe id="grown" src="/masked-frame" title="Agrandi" style="width:380px;transform:scale(1.5);transform-origin:0 0"></iframe></div>
    <iframe id="zoomed-other" title="Zoom autre origine" style="width:380px;zoom:1.5"></iframe>
  </div>
  <div class="card"><h6>Étagère</h6>
    <div id="shelf" style="height:100px;overflow:auto;border:1px solid #b8c2cc"><div style="display:flex;gap:8px"><iframe id="shelved" src="/masked-frame" title="Rangé" style="width:300px;flex:none;transform:scale(0.8);transform-origin:0 0"></iframe><iframe id="shelved-plain" src="/masked-frame" title="Rangé droit" style="width:400px;flex:none"></iframe></div><div style="height:300px"></div></div>
    <div class="row"><label for="shelf-note">Note</label><input id="shelf-note"></div>
    <button type="button" id="shelf-go">Ranger</button>
  </div>
</main>
<script>
document.querySelector('#zoomed-other').src = location.protocol + '//localhost:' + location.port + '/masked-frame';
// Tab in the note scrolls the list before the focus leaves the note, which makes its step.
document.querySelector('#shelf-note').addEventListener('keydown', (event) => { if (event.key === 'Tab') { document.querySelector('#shelf').scrollTop = 80; } });
</script>
</body></html>`;

const MASKED_NEST = `<!doctype html><html lang="fr"><head><title>Imbriqué</title>${STYLE}</head><body style="background:#fff;padding:4px">
<iframe src="/masked-nest-inner" title="Intérieur"></iframe></body></html>`;

const MASKED_NEST_INNER = `<!doctype html><html lang="fr"><head><title>Intérieur</title>${STYLE}</head><body style="background:#fff;padding:4px">
<label for="pre">Prérempli</label> <input id="pre" value="Pre-Imbrique-6060"></body></html>`;

// A sign-in that the page replaces with its next view as it is left, without loading a document, as saucedemo's
// does: at once, a moment after, holding its main thread for a while after, so that the view is drawn late, or inside
// a view transition that keeps the old view on screen over the new document; and one that sends a form, which loads
// the next document.
const ROUTE = `<!doctype html><html lang="fr"><head><title>Connexion</title>${STYLE}
<style>::view-transition-old(root) { animation: hold-old 1500ms step-end both }
::view-transition-new(root) { animation: hold-new 1500ms step-end both }
@keyframes hold-old { from { opacity: 1 } to { opacity: 0 } }
@keyframes hold-new { from { opacity: 0 } to { opacity: 1 } }</style></head><body>
<header>Gestion du personnel · Connexion</header>
<main>
  <div class="card" id="view" style="min-height:220px">
    <form id="login" action="/route-next" method="post">
      <div class="row"><label for="user">Utilisateur</label><input id="user" name="user" style="outline:none;caret-color:transparent"></div>
      <button type="button" id="enter">Entrer</button> <button type="button" id="enter-late">Entrer, vue tardive</button> <button type="button" id="enter-after">Entrer, vue après</button> <button type="submit" id="send">Envoyer</button>
    </form>
  </div>
</main>
<script>
function route(hold) {
  document.querySelector('#view').innerHTML = '<div id="next" style="height:200px;background:#2f9e44"></div>';
  const until = Date.now() + hold;
  while (Date.now() < until) {}
}
document.querySelector('#enter').addEventListener('click', () => route(0));
document.querySelector('#enter-late').addEventListener('click', () => route(1500));
document.querySelector('#enter-after').addEventListener('click', () => setTimeout(() => route(0), 100));
// Enter in the field: the old view stays drawn 1.5 s over a document that no longer holds it. With \`?moved\`, the page
// goes to another address as soon as the transition ends.
const moved = new URLSearchParams(location.search).has('moved');
document.querySelector('#user').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    document.startViewTransition(() => route(0)).finished.then(() => {
      if (moved) {
        history.pushState(null, '', '/route?later');
      }
    });
  }
});
</script>
</body></html>`;

const ROUTE_NEXT = `<!doctype html><html lang="fr"><head><title>Suite</title>${STYLE}</head><body>
<header>Gestion du personnel · Suite</header>
<main><div class="card"><div id="next" style="height:400px;background:#2f9e44"></div></div></main>
</body></html>`;

// The sign-in in a frame of the page's origin, whose own view transition keeps its old view on screen.
const ROUTE_FRAMED = `<!doctype html><html lang="fr"><head><title>Connexion encadrée</title>${STYLE}</head><body>
<header>Gestion du personnel · Connexion encadrée</header>
<main><div class="card"><iframe id="framed" src="/route" title="Connexion" style="height:420px"></iframe></div></main>
</body></html>`;

// The same in a frame of another origin (the same server reached as localhost).
const ROUTE_FRAMED_OTHER = `<!doctype html><html lang="fr"><head><title>Connexion encadrée ailleurs</title>${STYLE}</head><body>
<header>Gestion du personnel · Connexion encadrée ailleurs</header>
<main><div class="card"><iframe id="framed" title="Connexion" style="height:420px"></iframe></div></main>
<script>
document.querySelector('#framed').src = location.protocol + '//localhost:' + location.port + '/route';
</script>
</body></html>`;

// A sign-in whose form loads the next document inside a view transition: the old document's last view stays on screen
// over the new one 1.5 s. With `?soon`, the next document goes to another address 900 ms after its transition ends, as
// a tester who goes on at once.
const ROUTE_VT = `<!doctype html><html lang="fr"><head><title>Connexion</title>${STYLE}
<style>@view-transition { navigation: auto }</style></head><body>
<header>Gestion du personnel · Connexion</header>
<main>
  <div class="card" style="min-height:220px">
    <form action="/route-next-vt" method="get">
      <div class="row"><label for="user">Utilisateur</label><input id="user" style="outline:none;caret-color:transparent"></div>
      <button type="submit" id="send">Envoyer</button>
    </form>
  </div>
</main>
<script>
if (new URLSearchParams(location.search).has('soon')) {
  document.querySelector('form').insertAdjacentHTML('beforeend', '<input type="hidden" name="soon" value="1">');
}
</script>
</body></html>`;

const ROUTE_NEXT_VT = `<!doctype html><html lang="fr"><head><title>Suite</title>${STYLE}
<style>@view-transition { navigation: auto }
::view-transition-old(root) { animation: hold-old 1500ms step-end both }
::view-transition-new(root) { animation: hold-new 1500ms step-end both }
@keyframes hold-old { from { opacity: 1 } to { opacity: 0 } }
@keyframes hold-new { from { opacity: 0 } to { opacity: 1 } }</style>
<script>
if (new URLSearchParams(location.search).has('soon')) {
  addEventListener('pagereveal', (event) => {
    event.viewTransition?.finished.then(() => {
      setTimeout(() => history.pushState(null, '', '/route-next-vt?later'), 900);
    });
  });
}
</script></head><body>
<header>Gestion du personnel · Suite</header>
<main><div class="card"><div id="next" style="height:400px;background:#2f9e44"></div></div></main>
</body></html>`;

const WIDGETS = `<!doctype html><html lang="fr"><head><title>Choix</title>${STYLE}
<style>.control { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; min-height: 36px; padding: 2px 8px; border: 1px solid #b8c2cc; border-radius: 4px; background: #fff }
.control input { border: 0; padding: 4px 0; outline: none; background: transparent }
.chip { background: #e7f0f8; border-radius: 3px; padding: 0 6px }</style></head><body>
<header>Gestion du personnel · Choix</header>
<main>
  <div class="card"><h6>Choix</h6>
    <div class="row"><span id="groupe-label">Groupe</span><div id="single" class="control">
      <div style="display:grid;flex:1"><div id="single-value" style="grid-area:1/1">Groupe-Deux-Option-Un</div><input id="single-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-labelledby="groupe-label" style="grid-area:1/1;width:2px"></div>
      <span aria-hidden="true">▾</span></div></div>
    <div class="row"><span id="tags-label">Étiquettes</span><div id="tags" class="control">
      <span class="chip" id="chip-alpha">Puce-Alpha-81</span><span class="chip">Puce-Beta-92</span>
      <input id="tags-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-labelledby="tags-label" style="flex:1;min-width:60px"></div></div>
    <div class="row"><span>Films</span><div id="mui" style="position:relative;display:flex;flex-wrap:wrap;gap:4px;padding:6px 8px">
      <span class="chip" id="mui-chip">Film-Lima-12</span><input role="combobox" aria-autocomplete="list" aria-label="Films" style="border:0;outline:none;flex:1;min-width:40px;padding:0">
      <fieldset aria-hidden="true" style="position:absolute;inset:-5px 0 0;margin:0;padding:0 8px;border:1px solid #b8c2cc;border-radius:4px;pointer-events:none"><legend style="font-size:11px;visibility:hidden;max-width:0.01px;padding:0"><span>Films</span></legend></fieldset></div></div>
    <div class="row"><span>Mots-clés</span><div id="tom" class="control"><span class="chip" id="tom-chip">Puce-Mike-13 <a href="javascript:void(0)" tabindex="-1" title="Retirer">×</a></span><input role="combobox" aria-autocomplete="list" aria-label="Mots-clés" style="flex:1;min-width:40px"></div></div>
    <div class="row"><span>Fruits</span><div id="ng" style="background:#e0e2ec;padding:2px 8px;border-radius:4px 4px 0 0;display:flex;align-items:center;gap:8px"><span class="chip" id="ng-chip">Fruit-Romeo-18</span><span><label for="ng-input" style="font-size:11px">Fruits</label> <input id="ng-input" role="combobox" aria-autocomplete="list" style="border:0;background:transparent;padding:0;width:80px"></span></div></div>
    <div class="row"><span>Canton</span><div id="choices" class="control" role="listbox" aria-haspopup="true" tabindex="0"><div id="choices-value">Canton-November-14</div></div></div>
    <div class="row"><span>Bureau</span><div><div id="dd-value" style="padding:4px 0">Choisir</div><ul role="listbox" aria-label="Bureau" style="margin:0;padding:0;list-style:none;display:flex;gap:12px"><li role="option" id="dd-papa">Bureau-Papa-16</li><li role="option">Bureau-Quebec-17</li></ul></div></div>
    <div class="row"><label for="haut">Plus bas</label><input id="haut"></div>
    <div class="row"><label for="cache">Caché</label><input id="cache"></div>
    <div class="row"><label for="saisie">Saisie</label><div class="control"><span id="saisie-chips" style="display:contents"></span><input id="saisie" style="flex:1;min-width:60px"><button type="button" id="saisie-add" style="padding:2px 8px">Ajouter</button></div></div>
    <div class="row"><label for="saisie2">Saisie 2</label><div class="control"><span id="saisie2-chips" style="display:contents"></span><input id="saisie2" style="flex:1;min-width:60px"></div></div>
    <div class="row"><label for="maj">Majuscules</label><input id="maj"></div>
    <div class="row"><label for="saisie3">Saisie 3</label><div class="control"><span id="saisie3-chips" style="display:contents"></span><input id="saisie3" style="flex:1;min-width:60px"></div></div>
    <div class="row"><label for="apres">Après</label><input id="apres"></div>
    <div class="row"><span>Code</span><textarea id="code" rows="1" aria-label="Code" style="-webkit-text-fill-color:transparent">Ligne-Muette-55</textarea></div>
    <p id="prose">Le code dit Ligne-Muette-55 ici. <span id="cache-echo"></span></p>
    <p id="herbe">Pampa grass</p>
    <button type="button" id="done">Terminer</button>
  </div>
  <div class="card"><h6>Zone</h6><div id="zone" style="height:160px;overflow:auto;border:1px solid #b8c2cc;padding:8px">
    <div style="height:60px"></div><div class="row"><label for="interne">Interne</label><input id="interne"></div><div style="height:1200px"></div><button type="button" id="zone-bas">Bas de la zone</button></div></div>
  <div style="height:1800px"></div>
  <div class="card"><button type="button" id="bas">Tout en bas</button></div>
</main>
<script>
document.querySelector('#cache').addEventListener('change', (event) => {
  event.target.closest('.row').style.display = 'none';
  document.querySelector('#cache-echo').textContent = 'Reçu : ' + event.target.value;
});
function addChip(name = 'saisie') {
  const field = document.querySelector('#' + name);
  const chips = document.querySelector('#' + name + '-chips');
  if (field.value !== '') {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.id = name + '-chip-' + (chips.childElementCount + 1);
    chip.textContent = field.value;
    chips.append(chip);
    field.value = '';
  }
}
for (const name of ['saisie', 'saisie2', 'saisie3']) {
  document.querySelector('#' + name).addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addChip(name);
    }
  });
}
document.querySelector('#maj').addEventListener('input', (event) => { event.target.value = event.target.value.toUpperCase(); });
document.querySelector('#saisie-add').addEventListener('click', () => addChip());
for (const option of document.querySelectorAll('[role=option]')) {
  option.addEventListener('click', () => { document.querySelector('#dd-value').textContent = option.textContent; });
}
</script>
</body></html>`;

// What the tester types in editable elements and chooses with the keyboard, which the page then shows elsewhere: a
// note editor whose text a button publishes as a list, emptying it, with a bold button that keeps the focus in it; a
// message editor holding a zero-width space, as Lexical's and CKEditor's do, that the page sends and empties on Enter,
// as a chat does, naming the last message in a reaction button that does not take the focus; an editor in an open
// shadow root, copied outside it, in a button's name and a line; a title the page takes from its editor as it loses the focus; a select built as MUI builds its own, the focus moving to its options; one built as Angular
// Material builds its own, the focus staying on it and naming the active option; a list of options that are buttons,
// which the browser clicks on Enter. Each choice is written again in a line of the page.
const TYPING = `<!doctype html><html lang="fr"><head><title>Saisie libre</title>${STYLE}
<style>.editor{border:1px solid #b8c2cc;padding:6px;min-height:24px}.editor p{margin:0 0 6px}[role=listbox]{border:1px solid #b8c2cc;margin:4px 0;padding:2px}[role=option]{padding:2px 6px}[role=option]:focus,.active{background:#cfe2ff}[role=combobox]{border:1px solid #b8c2cc;padding:6px;min-height:20px}</style></head><body>
<main><div class="card"><h6>Saisie libre</h6>
  <div class="row"><span>Note</span><div id="note" class="editor" contenteditable="true" role="textbox" aria-label="Note"><p><br></p></div></div>
  <div class="row"><button type="button" id="bold">Gras</button> <button type="button" id="publish">Publier</button></div>
  <ul id="published" aria-label="Publiées"></ul>
  <div class="row"><span>Message</span><div id="message" class="editor" contenteditable="true" aria-label="Message">&#8203;</div></div>
  <ul id="chat" aria-label="Discussion"></ul>
  <div class="row"><span id="react" role="button" aria-label="Réagir">☺</span></div>
  <div class="row"><span>Ombre</span><shadow-editor id="shadow"></shadow-editor></div>
  <div class="row"><button type="button" id="shadow-send">Envoyer</button></div>
  <p id="shadow-shown">Rien à envoyer</p>
  <div class="row"><span>Titre</span><div id="title" class="editor" contenteditable="true" aria-label="Titre"></div></div>
  <p id="title-shown">Sans titre</p>
  <div class="row"><span id="bureau-label">Bureau</span><div id="bureau" role="combobox" tabindex="0" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="bureau-label"></div></div>
  <ul id="bureau-list" role="listbox" aria-labelledby="bureau-label" hidden><li role="option" tabindex="-1">Bureau-Nord-2210</li><li role="option" tabindex="-1">Bureau-Sud-4432</li><li role="option" tabindex="-1">Bureau-Est-6654</li></ul>
  <p id="bureau-picked">Aucun bureau</p>
  <div class="row"><span id="ville-label">Ville</span><div id="ville" role="combobox" tabindex="0" aria-haspopup="listbox" aria-expanded="false" aria-controls="ville-list" aria-labelledby="ville-label"></div></div>
  <p id="ville-picked">Aucune ville</p>
  <div class="row"><span id="taille-label">Taille</span><button type="button" id="taille" aria-haspopup="listbox" aria-expanded="false">Choisir</button></div>
  <div id="taille-list" role="listbox" aria-labelledby="taille-label" hidden><button type="button" role="option">Taille-Petite-1180</button><button type="button" role="option">Taille-Grande-3390</button></div>
  <p id="taille-picked">Aucune taille</p>
  <div class="row"><textarea id="long" rows="1" cols="20" aria-label="Long"></textarea> <button type="button" id="done">Terminer</button></div>
</div></main>
<div id="overlay"><div id="ville-list" role="listbox" aria-labelledby="ville-label" hidden><div role="option" id="ville-1">Ville-Alpha-3301</div><div role="option" id="ville-2">Ville-Beta-5502</div><div role="option" id="ville-3">Ville-Gamma-7703</div></div></div>
<script>
const $ = (selector) => document.querySelector(selector);
$('#bold').addEventListener('mousedown', (event) => event.preventDefault());
$('#bold').addEventListener('click', () => document.execCommand('bold'));
$('#publish').addEventListener('click', () => {
  for (const line of $('#note').innerText.split('\\n').filter((one) => one.trim() !== '')) {
    $('#published').insertAdjacentHTML('beforeend', '<li></li>');
    $('#published').lastElementChild.textContent = line;
  }
  $('#note').innerHTML = '<p><br></p>';
});
$('#message').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    $('#chat').insertAdjacentHTML('beforeend', '<li></li>');
    const sent = $('#message').textContent.replaceAll('\u200B', '');
    $('#chat').lastElementChild.textContent = sent;
    $('#react').setAttribute('aria-label', 'Réagir à ' + sent);
    $('#message').textContent = '\u200B';
  }
});
// The reaction button and the messages keep the focus where it is, as a chat's toolbar does.
$('#react').addEventListener('mousedown', (event) => event.preventDefault());
$('#chat').addEventListener('mousedown', (event) => event.preventDefault());
customElements.define('shadow-editor', class extends HTMLElement {
  connectedCallback() {
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<div contenteditable="true" aria-label="Ombre" class="editor" style="border:1px solid #b8c2cc;padding:6px;min-height:24px;min-width:300px"></div>';
    const editor = root.querySelector('div');
    editor.addEventListener('input', () => {
      $('#shadow-send').setAttribute('aria-label', 'Envoyer ' + editor.textContent);
      $('#shadow-shown').textContent = 'À envoyer : ' + editor.textContent;
    });
  }
});
// The title is taken from its editor as it loses the focus, which is then emptied.
// It is shown again with its accents decomposed (NFD), which looks the same, and in capitals without them, its
// hyphens written as another dash between spaces (ß is SS in capitals).
$('#title').addEventListener('focusout', () => {
  const typed = $('#title').textContent.normalize('NFD');
  $('#title-shown').textContent = 'Titre : ' + typed + ' (' + typed.replaceAll(/\\p{M}/gu, '').toUpperCase().replaceAll('-', ' ‐ ') + ')';
  $('#done').title = 'Enregistrer ' + typed;
  $('#title').textContent = '';
});
// Bureau: the focus moves into the list, as in MUI's menu.
const bureau = $('#bureau'), bureauList = $('#bureau-list');
const bureauOptions = [...bureauList.querySelectorAll('[role=option]')];
const openBureau = () => { bureauList.hidden = false; bureau.setAttribute('aria-expanded', 'true'); bureauOptions[0].focus(); };
const chooseBureau = (option) => {
  bureau.textContent = option.textContent; $('#bureau-picked').textContent = 'Bureau choisi : ' + option.textContent;
  bureauList.hidden = true; bureau.setAttribute('aria-expanded', 'false'); bureau.focus();
};
bureau.addEventListener('click', openBureau);
bureau.addEventListener('keydown', (event) => { if (['Enter', ' ', 'ArrowDown'].includes(event.key)) { event.preventDefault(); openBureau(); } });
bureauList.addEventListener('keydown', (event) => {
  const at = bureauOptions.indexOf(document.activeElement);
  if (event.key === 'ArrowDown') { event.preventDefault(); bureauOptions[Math.min(at + 1, bureauOptions.length - 1)].focus(); }
  if (event.key === 'Enter') { event.preventDefault(); chooseBureau(document.activeElement); }
});
bureauList.addEventListener('click', (event) => { const option = event.target.closest('[role=option]'); if (option) chooseBureau(option); });
// Ville: the focus stays on the select, which names the active option, as Angular Material's does.
const ville = $('#ville'), villeList = $('#ville-list');
const villeOptions = [...villeList.querySelectorAll('[role=option]')];
let active = 0;
const showActive = () => { villeOptions.forEach((one, index) => one.classList.toggle('active', index === active)); ville.setAttribute('aria-activedescendant', villeOptions[active].id); };
const openVille = () => { const box = ville.getBoundingClientRect(); villeList.style.cssText = 'position:absolute;background:#fff;left:' + box.left + 'px;top:' + (box.bottom + scrollY) + 'px'; villeList.hidden = false; ville.setAttribute('aria-expanded', 'true'); active = 0; showActive(); };
const chooseVille = (option) => {
  ville.textContent = option.textContent; $('#ville-picked').textContent = 'Ville choisie : ' + option.textContent;
  villeList.hidden = true; ville.setAttribute('aria-expanded', 'false'); ville.removeAttribute('aria-activedescendant');
};
ville.addEventListener('click', () => { if (villeList.hidden) openVille(); });
ville.addEventListener('keydown', (event) => {
  if (villeList.hidden) { if ([' ', 'Enter', 'ArrowDown'].includes(event.key)) { event.preventDefault(); openVille(); } return; }
  if (event.key === 'ArrowDown') { event.preventDefault(); active = Math.min(active + 1, villeOptions.length - 1); showActive(); }
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); chooseVille(villeOptions[active]); }
});
villeList.addEventListener('click', (event) => { const option = event.target.closest('[role=option]'); if (option) chooseVille(option); });
// Taille: options that are buttons, which the browser clicks on Enter.
const taille = $('#taille'), tailleList = $('#taille-list');
taille.addEventListener('click', () => { tailleList.hidden = false; taille.setAttribute('aria-expanded', 'true'); tailleList.querySelector('button').focus(); });
tailleList.addEventListener('keydown', (event) => { if (event.key === 'ArrowDown') { event.preventDefault(); document.activeElement.nextElementSibling?.focus(); } });
tailleList.addEventListener('click', (event) => {
  const option = event.target.closest('[role=option]');
  if (option) { $('#taille-picked').textContent = 'Taille choisie : ' + option.textContent; tailleList.hidden = true; taille.setAttribute('aria-expanded', 'false'); }
});
</script>
</body></html>`;

// Selects built from other elements whose options say which one they are beyond their text: a country list as
// intl-tel-input renders it (each option's codes, a flag named by its code, an image whose `alt` names the country; the
// field shows the chosen flag and names the option by its id), a language picker built from links, a select as MUI
// renders it with a `data-value` that is not the label. The page puts the name typed in its title, and shows the
// country chosen again in a summary.
const COUNTRY = (code: string, dial: string, name: string, list = 0): string =>
  `<li role="option" id="iti-${String(list)}__item-${code}" class="iti__country" aria-selected="false" data-country-code="${code}" data-dial-code="${dial}" tabindex="-1"><div class="iti__flag iti__${code}"></div><img alt="Drapeau ${name}" src="/flags/${code}.png" width="1" height="1"> <span class="iti__country-name">${name}</span> <span class="iti__dial-code">+${dial}</span></li>`;

const CHOICES = `<!doctype html><html lang="fr"><head><title>Dossier</title>${STYLE}
<style>[role=listbox] { list-style: none; margin: 4px 0; padding: 0; border: 1px solid #b8c2cc; border-radius: 4px; background: #fff }
[role=option] { display: block; padding: 4px 8px; cursor: pointer; color: inherit; text-decoration: none }
[role=combobox] { border: 1px solid #b8c2cc; border-radius: 4px; padding: 6px 8px; cursor: pointer; background: #fff }</style></head><body>
<header>Gestion du personnel · Coordonnées</header>
<main>
  <div class="card"><h6>Coordonnées</h6>
    <div class="row"><label for="nom">Nom</label><input id="nom"></div>
    <div class="row"><span id="pays-label">Pays</span><div class="iti"><div role="combobox" id="pays" aria-labelledby="pays-label" aria-controls="pays-list" aria-expanded="false" tabindex="0"><div class="iti__flag"></div> Choisir</div>
      <ul role="listbox" id="pays-list" aria-labelledby="pays-label" hidden>${COUNTRY("de", "49", "Allemagne")}${COUNTRY("ch", "41", "Suisse")}${COUNTRY("fr", "33", "France")}</ul></div></div>
    <div class="row"><span id="livraison-label">Livraison</span><div class="iti"><div role="combobox" id="livraison" aria-labelledby="livraison-label" aria-controls="livraison-list" aria-expanded="false" tabindex="0"><div class="iti__flag"></div> Choisir</div>
      <ul role="listbox" id="livraison-list" aria-labelledby="livraison-label" hidden>${COUNTRY("it", "39", "Italie", 1)}${COUNTRY("at", "43", "Autriche", 1)}${COUNTRY("be", "32", "Belgique", 1)}</ul></div></div>
    <div class="row"><span id="langue-label">Langue</span><div><div role="combobox" id="langue" aria-labelledby="langue-label" aria-controls="langue-list" aria-expanded="false" tabindex="0">Choisir</div>
      <div role="listbox" id="langue-list" aria-labelledby="langue-label" hidden><a role="option" href="/lang/it" class="lang">Italiano</a><a role="option" href="/lang/rm" class="lang">Rumantsch</a></div></div></div>
    <div class="row"><span id="niveau-label">Niveau</span><div><div role="combobox" id="niveau" aria-labelledby="niveau-label" aria-controls="niveau-list" aria-expanded="false" tabindex="0">Choisir</div>
      <ul role="listbox" id="niveau-list" aria-labelledby="niveau-label" hidden><li role="option" class="MuiMenuItem-root" data-value="niveau-bas">Bas</li><li role="option" class="MuiMenuItem-root" data-value="niveau-moyen">Moyen</li><li role="option" class="MuiMenuItem-root" data-value="niveau-eleve">Élevé</li></ul></div></div>
    <div class="row"><span id="service-label">Service</span><div><div role="combobox" id="service" aria-labelledby="service-label" aria-controls="service-list" aria-expanded="false" tabindex="0">Choisir</div>
      <ul role="listbox" id="service-list" aria-labelledby="service-label" hidden><li class="group"><div class="group-label">Quorvantes</div><ul class="group-ul"><li role="option" id="service-option-0" class="option">Quaxeline</li><li role="option" id="service-option-1" class="option">Quimbrelle</li></ul></li><li class="group"><div class="group-label">Brelandes</div><ul class="group-ul"><li role="option" id="service-option-2" class="option">Braskovane</li></ul></li></ul></div></div>
    <div class="actions"><p id="summary">Pays choisi : aucun</p> <button type="button" id="valider">Valider</button></div>
  </div>
</main>
<script>
document.querySelector('#nom').addEventListener('input', (event) => { document.title = 'Dossier de ' + event.target.value; });
for (const name of ['pays', 'livraison', 'langue', 'niveau', 'service']) {
  const field = document.querySelector('#' + name);
  const list = document.querySelector('#' + name + '-list');
  // As MUI's menu does, the list opened takes the focus on its first option, and the arrows move it.
  field.addEventListener('click', () => { list.hidden = false; field.setAttribute('aria-expanded', 'true'); list.querySelector('[role=option]').focus(); });
  list.addEventListener('keydown', (event) => {
    const options = [...list.querySelectorAll('[role=option]')];
    const at = options.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      options[Math.max(0, Math.min(options.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))].focus();
    } else if (event.key === 'Enter' && at >= 0) {
      event.preventDefault();
      pick(options[at]);
    }
  });
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[role=option]');
    if (option === null) return;
    event.preventDefault();
    pick(option);
  });
  function pick(option) {
    for (const one of list.querySelectorAll('[role=option]')) one.setAttribute('aria-selected', String(one === option));
    list.hidden = true;
    field.setAttribute('aria-expanded', 'false');
    if (name === 'pays' || name === 'livraison') {
      const code = option.dataset.countryCode;
      const country = option.querySelector('.iti__country-name').textContent;
      field.innerHTML = '<div class="iti__flag iti__' + code + '"></div> ' + country;
      field.setAttribute('aria-activedescendant', option.id);
      field.title = country;
      if (name === 'pays') document.querySelector('#summary').textContent = 'Pays choisi : ' + country;
    } else {
      field.textContent = option.textContent;
    }
  }
}
</script>
</body></html>`;

// Editors in frames with no address of their own: a srcdoc frame whose body is editable (TinyMCE's classic mode), a
// blank frame made editable as a whole (`designMode`), and a blank frame the page rewrites with `document.open()` once
// it exists, as CKEditor 4 writes its editing frame; then a button that repeats what the first frame holds in the page,
// and a name typed in the page that a preview frame repeats, each field emptied once its value is repeated; a sandboxed srcdoc frame, which may not read its parent,
// and a data: frame, whose address holds its content, each with an editable body.
const BLANK_FRAMES = `<!doctype html><html lang="fr"><head><title>Cadres sans adresse</title>${STYLE}</head><body>
<main><div class="card"><h2>Notes</h2>
  <iframe id="srcdoc" title="Note srcdoc" srcdoc="<body contenteditable='true' style='min-height:40px'><p></p></body>" style="width:420px;height:60px"></iframe>
  <iframe id="design" title="Note design" style="width:420px;height:60px"></iframe>
  <iframe id="written" title="Note écrite" style="width:420px;height:60px"></iframe>
  <div class="row"><span></span><button type="button" id="send">Envoyer</button></div><p id="echo"></p>
  <div class="row"><label for="nom">Nom</label><input id="nom"></div>
  <iframe id="apercu" title="Aperçu" srcdoc="<body><p>Aperçu</p></body>" style="width:420px;height:40px"></iframe>
  <iframe id="sandboxed" title="Isolé" sandbox="allow-scripts" srcdoc="<body contenteditable='true' style='min-height:30px'><p></p></body>" style="width:420px;height:50px"></iframe>
  <iframe id="data" title="Données" src="data:text/html,<body contenteditable='true' style='min-height:30px'><p></p></body>" style="width:420px;height:50px"></iframe>
</div></main>
<script>
document.querySelector('#design').contentDocument.designMode = 'on';
setTimeout(() => {
  const written = document.querySelector('#written').contentDocument;
  written.open();
  written.write('<!doctype html><html><body contenteditable="true" style="min-height:40px"><p></p></body></html>');
  written.close();
}, 300);
document.querySelector('#nom').addEventListener('change', (event) => {
  document.querySelector('#apercu').contentDocument.body.firstElementChild.textContent = 'Bonjour ' + event.target.value;
  event.target.value = '';
});
document.querySelector('#send').addEventListener('click', () => {
  const editor = document.querySelector('#srcdoc').contentDocument.body;
  document.querySelector('#echo').textContent = 'Envoyé : ' + editor.innerText;
  editor.innerHTML = '<p></p>';
});
</script>
</body></html>`;

// Frames a transform turns or mirrors without changing the size they are drawn at, each typed in and beside a chip
// the frame's page made: mirrored by `transform` on the frame, turned half a turn by `rotate` on an element around
// it, a frame of another origin turned half a turn with no border, whose drawn box then has its viewport's size, and a
// frame in the shadow root of an element flipped upside down, and a frame of the page slotted into a shadow root
// that mirrors its slot. Then a frame only moved by a translation, whose fields are placed as they are.
const TURNED = `<!doctype html><html lang="fr"><head><title>Cadres retournés</title>${STYLE}</head><body>
<header>Gestion du personnel · Cadres retournés</header>
<main>
  <div class="card"><h6>Retournés</h6>
    <iframe id="mirrored" src="/masked-frame" title="Miroir" style="transform:scaleX(-1)"></iframe>
    <div style="rotate:180deg"><iframe id="turned" src="/masked-frame" title="Demi-tour"></iframe></div>
    <iframe id="turned-other" title="Demi-tour autre origine" style="border:0;transform:rotate(180deg)"></iframe>
    <div id="flipped" style="transform:scaleY(-1)"></div>
    <div id="slot-host"><iframe id="slotted" src="/masked-frame" title="Dans un emplacement"></iframe></div>
    <iframe id="moved" src="/masked-frame" title="Déplacé" style="transform:translate(12px,4px)"></iframe>
    <button type="button" id="done">Terminer</button>
  </div>
</main>
<script>
document.querySelector('#turned-other').src = location.protocol + '//localhost:' + location.port + '/masked-frame';
document.querySelector('#flipped').attachShadow({ mode: 'open' }).innerHTML = '<iframe id="shadowed" src="/masked-frame" title="Dans une ombre" style="width:100%;height:90px;border:1px dashed #b8c2cc"></iframe>';
document.querySelector('#slot-host').attachShadow({ mode: 'open' }).innerHTML = '<div style="transform:scaleX(-1)"><slot></slot></div>';
</script>
</body></html>`;

// A page whose head holds a title, styles and a script, and whose body holds what the page does not draw beside what it
// does: a style inside a block and inside a button, a script, a `noscript` and a `template`. Its content is short, so that
// a click below it lands on `html`, the page's background.
const BACKGROUND = `<!doctype html><html lang="fr"><head><title>Titre de l'onglet</title>${STYLE}<script>window.headScript = 1;</script></head><body>
<header>Gestion du personnel · Fiche</header>
<main><div class="card" id="widget"><style>#widget p { margin: 0 }</style><h6>Bloc stylé</h6><p>Texte du bloc</p></div>
  <div class="card"><h6>Remarque</h6><div id="remark" contenteditable="true" aria-label="Remarque" style="min-height:24px;border:1px solid #b8c2cc"></div></div>
  <div class="card"><button type="button" id="styled"><style>#styled { letter-spacing: 1px }</style>Valider</button></div>
  <noscript>Activez JavaScript</noscript><template><p>Modèle de ligne</p></template></main>
<script>window.bodyScript = 1;</script>
</body></html>`;

// Each kind of place a step's element can be in as its screenshot is taken (`e2e/highlight.e2e.ts`): a small button, a
// large canvas clicked off its middle, a button the page replaces by a new one as a framework redraws it, a button it
// replaces by a much smaller one, and one it replaces by an element of another kind at the same place, a button that
// scrolls the page, one that removes itself, one that opens a layer over the whole page.
const HIGHLIGHT = `<!doctype html><html lang="fr"><head><title>Surlignage</title>${STYLE}</head><body>
<header>Gestion du personnel · Plan</header>
<main><div class="card"><h6>Actions</h6><button type="button" id="send">Envoyer</button></div>
  <div class="card"><h6>Plan</h6><canvas id="map" width="420" height="220" style="display:block;background:#e9eef3"></canvas></div>
  <div class="card"><button type="button" id="add" onclick="const next = document.createElement('button'); next.type = 'button'; next.id = 'added'; next.textContent = 'Retirer'; this.replaceWith(next)">Ajouter</button></div>
  <div class="card"><button type="button" id="shrink" style="width:120px;height:40px" onclick="const next = document.createElement('button'); next.type = 'button'; next.textContent = '-'; next.style.cssText = 'width:40px;height:40px;margin-left:40px'; this.replaceWith(next)">Réduire</button></div>
  <div class="card"><button type="button" id="swap" style="width:120px;height:40px" onclick="const next = document.createElement('span'); next.textContent = 'Échangé'; next.style.cssText = 'display:inline-block;width:120px;height:40px'; this.replaceWith(next)">Échanger</button></div>
  <div class="card"><button type="button" id="down" onclick="window.scrollBy(0, 200)">Descendre</button>
    <button type="button" id="remove" onclick="this.remove()">Retirer</button>
    <button type="button" id="open" onclick="document.querySelector('#layer').hidden = false">Ouvrir</button></div>
  <div style="height:1600px"></div></main>
<div id="layer" hidden style="position:fixed;inset:0;background:#fff;padding:40px">Fenêtre ouverte</div>
</body></html>`;

/**
 * Two pages each of one flat colour, the recorded one with three buttons, the other with none: a screenshot of either
 * says by its colour which tab it shows (`e2e/other-tab.e2e.ts`).
 */
export const RECORDED_COLOUR = [40, 150, 90] as const;
export const OTHER_COLOUR = [200, 50, 60] as const;
const flat = (title: string, [red, green, blue]: readonly number[], body = ""): string =>
  `<!doctype html><html lang="fr"><head><title>${title}</title>${STYLE}</head><body style="background:rgb(${String(red)},${String(green)},${String(blue)})">
<main style="margin:24px">${body}</main></body></html>`;
const RECORDED = flat(
  "Onglet enregistré",
  RECORDED_COLOUR,
  '<button type="button">Un</button> <button type="button">Deux</button> <button type="button">Trois</button>',
);
const OTHER = flat("Autre onglet", OTHER_COLOUR);

/**
 * The page of `e2e/transition-frames.e2e.ts`:
 * - `#go` starts a view transition of the whole page lasting `SHARED_TRANSITION_MS`, and `#nom` and `#ville`, far
 *   apart, are filled during it: the steps share the one screenshot taken once it ends.
 * - `#redraw` clicked, and `#code` left, start one in which the page replaces them by a new node, as a framework
 *   redraws what it handles.
 * - `#add` adds a button beside `#drop`, which then removes itself: the added one takes its place.
 *
 * The transition cannot be much shorter or longer: the third step's capture, two `SHOT_SPACING_MS` turns after the
 * click's, must still see it run, and it must end within `TRANSITION_WAIT_MS` of the click's capture, else the steps
 * get no screenshot (`src/screenshots/shots.ts`). Each check fails, rather than passes, on either side.
 */
export const SHARED_TRANSITION_MS = 2500;
const SHARED_TRANSITION = `<!doctype html><html lang="fr"><head><title>Transition</title>${STYLE}
<style>::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation-duration: ${String(SHARED_TRANSITION_MS)}ms }</style></head><body>
<main style="max-width:none;margin:24px;grid-template-columns:320px 320px">
  <button type="button" id="go" style="grid-column:1/3;justify-self:start">Animer</button>
  <label>Nom <input id="nom"></label>
  <label style="margin-top:200px">Ville <input id="ville"></label>
  <p id="out" style="grid-column:1/3">Avant</p>
  <button type="button" id="redraw" style="width:140px;height:40px">Redessiner</button>
  <label>Code <input id="code"></label>
  <div style="display:flex;gap:0"><button type="button" id="drop" style="width:140px;height:40px" onclick="this.remove()">Retirer</button></div>
  <button type="button" id="add" style="justify-self:start" onclick="const next = document.createElement('button'); next.type = 'button'; next.textContent = 'Ajouté'; next.style.cssText = 'width:140px;height:40px'; document.querySelector('#drop').after(next)">Ajouter</button>
</main>
<script>document.querySelector('#go').addEventListener('click', () => {
  document.startViewTransition(() => { document.querySelector('#out').textContent = 'Après'; });
});
document.querySelector('#redraw').addEventListener('click', ({ currentTarget: old }) => {
  document.startViewTransition(() => {
    const next = document.createElement('button');
    next.type = 'button';
    next.id = 'redrawn';
    next.textContent = 'Redessiné';
    next.style.cssText = old.style.cssText;
    old.replaceWith(next);
  });
});
document.querySelector('#code').addEventListener('change', ({ currentTarget: old }) => {
  document.startViewTransition(() => {
    const next = document.createElement('input');
    next.id = 'recode';
    next.value = old.value;
    old.replaceWith(next);
  });
});</script>
</body></html>`;

const PAGES: ReadonlyMap<string, string> = new Map([
  ["/form", FORM],
  ["/frame", FRAME],
  ["/done", DONE],
  ["/strict", DONE],
  ["/late", LATE],
  ["/controls", CONTROLS],
  ["/dossier", DOSSIER],
  ["/shadow", SHADOW],
  ["/sign-in", SIGN_IN],
  ["/masked", MASKED],
  ["/masked-frame", MASKED_FRAME],
  ["/masked-drawn", DRAWN],
  ["/masked-turned", TURNED],
  ["/masked-nest", MASKED_NEST],
  ["/masked-nest-inner", MASKED_NEST_INNER],
  ["/route", ROUTE],
  ["/route-next", ROUTE_NEXT],
  ["/route-vt", ROUTE_VT],
  ["/route-framed", ROUTE_FRAMED],
  ["/route-framed-other", ROUTE_FRAMED_OTHER],
  ["/route-next-vt", ROUTE_NEXT_VT],
  ["/widgets", WIDGETS],
  ["/typing", TYPING],
  ["/choices", CHOICES],
  ["/blank-frames", BLANK_FRAMES],
  ["/background", BACKGROUND],
  ["/highlight", HIGHLIGHT],
  ["/recorded", RECORDED],
  ["/other", OTHER],
  ["/shared-transition", SHARED_TRANSITION],
]);

const EXTENSION = join(import.meta.dir, "../dist");

export interface App {
  readonly server: Bun.Server<undefined>;
  readonly origin: string;
}

/** Serves the application under test on a free local port. */
export function startApp(): App {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      const html = PAGES.get(path);
      const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
      // A page that refuses every style and script, its own too: what the extension draws there must still show.
      if (path === "/strict") {
        headers["content-security-policy"] = "default-src 'none'; style-src 'none'";
      }
      return html === undefined
        ? new Response("", { status: 404 })
        : new Response(html, { headers });
    },
  });
  return { server, origin: `http://127.0.0.1:${String(server.port)}` };
}

/** The process environment without its unset names, as Playwright takes it. */
export function definedEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
}

/**
 * A UTF-8 locale for a browser launched from a process that has none, as a container's is (`POSIX`): Chromium
 * there writes a download whose name holds a character outside ASCII under another name.
 */
function utf8Locale(env: Readonly<Record<string, string>>): Record<string, string> {
  // The first of the three that is set and not empty decides, as in the C library.
  const named = [env["LC_ALL"], env["LC_CTYPE"], env["LANG"]].find(
    (one) => one !== undefined && one !== "",
  );
  return /utf-?8/iu.test(named ?? "") ? {} : { LC_ALL: "C.UTF-8" };
}

/** One DevTools command on its own socket. */
function send(
  socketUrl: string,
  method: string,
  params: Readonly<Record<string, string | boolean>>,
): Promise<z.infer<typeof DevtoolsReply>> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(socketUrl);
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ id: 1, method, params }));
    });
    socket.addEventListener("message", (event) => {
      socket.close();
      const reply = DevtoolsReply.safeParse(JSON.parse(String(event.data)));
      if (!reply.success) {
        reject(new Error(`${method} answered what the kit cannot read: ${reply.error.message}`));
      } else if (reply.data.error === undefined) {
        resolve(reply.data);
      } else {
        reject(new Error(`${method} failed: ${reply.data.error.message}`));
      }
    });
    socket.addEventListener("error", () => {
      reject(new Error(`The DevTools socket for ${method} failed.`));
    });
  });
}

/**
 * Lets downloads keep the name and folders the extension gives them: Playwright otherwise saves them under random
 * names in its own folder.
 */
async function allowDownloads(port: number): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${String(port)}/json/version`);
  const version = BrowserVersion.parse(await response.json());
  await send(version.webSocketDebuggerUrl, "Browser.setDownloadBehavior", { behavior: "default" });
}

/** Evaluates `expression` in the page behind a DevTools WebSocket and returns its JSON value. */
async function evaluateAt(socketUrl: string, expression: string): Promise<unknown> {
  const reply = await send(socketUrl, "Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  const details = reply.result?.exceptionDetails;
  if (details !== undefined) {
    throw new Error(`Popup evaluation failed: ${details.text}`);
  }
  return reply.result?.result?.value;
}

/** The browser the checks run on, as a report names it: its version and the binary that holds it. */
export async function browserVersion(): Promise<string> {
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  try {
    return `Chromium ${browser.version()} at ${chromium.executablePath()}`;
  } finally {
    await browser.close();
  }
}

export interface LaunchOptions {
  readonly headless: boolean;
  readonly slowMo?: number;
  readonly viewport?: { readonly width: number; readonly height: number } | null;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** The unpacked extension to load, the build by default. */
  readonly extension?: string;
  /** A profile an earlier launch left, for what a browser keeps from one launch to the next. */
  readonly profile?: string;
  /** The browser asks where to save each download, as Chrome's `PromptForDownloadLocation` policy makes it. */
  readonly promptForDownload?: boolean;
}

export interface Launched {
  readonly context: BrowserContext;
  readonly worker: Worker;
  readonly port: number;
  readonly profile: string;
  readonly downloads: string;
}

/** Chromium with the built extension loaded and a DevTools port open, through which the popup is driven. */
export async function launch({
  headless,
  slowMo = 0,
  viewport = { width: 1280, height: 800 },
  args = [],
  env = definedEnv(),
  extension = EXTENSION,
  profile: kept,
  promptForDownload = false,
}: LaunchOptions): Promise<Launched> {
  const profile = kept ?? (await mkdtemp(join(tmpdir(), "stepcapture-")));
  const downloads = join(profile, "Downloads");
  if (kept === undefined) {
    // Chromium writes the extension's downloads to its default folder, the user's Downloads unless the profile says.
    await mkdir(join(profile, "Default"), { recursive: true });
    await writeFile(
      join(profile, "Default", "Preferences"),
      JSON.stringify({
        download: { default_directory: downloads, prompt_for_download: promptForDownload },
        // A sign-in with a password known to have leaked (a demo site's, saucedemo's `secret_sauce`) opens Chromium's
        // "change your password" dialog, which no one closes in a headless browser and which takes every click and
        // key from the page: the page, and the recorder, then hear nothing (issue #40).
        // A shown browser also offers to save the password typed: its bubble covers the page and takes the clicks.
        profile: { password_manager_leak_detection: false, password_manager_enabled: false },
        credentials_enable_service: false,
        // and the downloads bubble opens on each download, over the page.
        download_bubble: { partial_view_enabled: false },
        // The kit's pages are French and Chromium on Linux takes the system's language, whatever `--lang` says: a
        // shown browser opens its translation bubble over them, which takes the focus, and where Google's service
        // answers (the CI) the page is often translated mid-check: its labels change, the checks find nothing (#37).
        translate: { enabled: false },
      }),
    );
  }
  // Chromium also stages each download as a temporary file in the XDG download folder, which it reads from
  // user-dirs.dirs: without one of its own, those files pass through the user's real Downloads.
  const config = join(profile, "xdg-config");
  await mkdir(config, { recursive: true });
  await writeFile(join(config, "user-dirs.dirs"), `XDG_DOWNLOAD_DIR="${downloads}"\n`);
  const free = Bun.serve({ port: 0, fetch: () => new Response("") });
  const { port } = free;
  await free.stop(true);
  if (port === undefined) {
    throw new Error("No free port for DevTools.");
  }
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless,
    slowMo,
    viewport,
    env: { ...env, ...utf8Locale(env), XDG_CONFIG_HOME: config },
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      `--remote-debugging-port=${String(port)}`,
      ...args,
    ],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await allowDownloads(port);
  return { context, worker, port, profile, downloads };
}

export interface PopupDriver {
  /** Opens the popup as a click on the extension icon would. */
  readonly open: () => Promise<void>;
  /** Finds the popup once it is open, by the API or by the tester's shortcut or click. */
  readonly attach: () => Promise<void>;
  readonly run: (expression: string) => Promise<unknown>;
  readonly click: (selector: string) => Promise<unknown>;
  readonly text: (selector: string) => Promise<string>;
  readonly visible: (selector: string) => Promise<boolean>;
  /** Waits until the text of `selector` passes `accept`, `seconds` at most (5 unless said). */
  readonly waitText: (
    selector: string,
    accept: (value: string) => boolean,
    seconds?: number,
  ) => Promise<string>;
  readonly start: (name: string) => Promise<unknown>;
  /** Writes what the popup shows to a PNG file. */
  readonly screenshot: (file: string) => Promise<void>;
}

/** Tries `attempt` every `everyMs` until it gives a value, `times` at most. */
async function poll<T>(
  times: number,
  everyMs: number,
  attempt: () => Promise<T | undefined>,
): Promise<T | undefined> {
  for (let tried = 0; tried < times; tried += 1) {
    const value = await attempt();
    if (value !== undefined) {
      return value;
    }
    await Bun.sleep(everyMs);
  }
  return undefined;
}

/**
 * The toolbar popup, which Playwright does not list as a page, driven through DevTools; with `path`
 * `/popup.html?surface=panel`, the side panel, which serves the same page.
 */
export function popupDriver(worker: Worker, port: number, path = "/popup.html"): PopupDriver {
  let socketUrl: string | null = null;

  function run(expression: string): Promise<unknown> {
    if (socketUrl === null) {
      throw new Error("Open the popup first.");
    }
    return evaluateAt(socketUrl, expression);
  }

  async function attach(): Promise<void> {
    const found = await poll(50, 100, async () => {
      const response = await fetch(`http://127.0.0.1:${String(port)}/json/list`);
      return Targets.parse(await response.json()).find(({ url }) => url.endsWith(path))
        ?.webSocketDebuggerUrl;
    });
    if (found === undefined) {
      throw new Error("The popup did not open.");
    }
    socketUrl = found;
    await run(
      `new Promise((resolve) => document.readyState === 'complete' ? resolve(1) : addEventListener('load', () => resolve(1)))`,
    );
  }

  async function open(): Promise<void> {
    // The settings may have the toolbar icon open the side panel, which serves the same page: the popup is set back
    // for the check, which opens it as the icon would. A service worker just started may take it off again as it
    // applies the settings, and `openPopup` then refuses: it is set back until the popup opens.
    for (let tried = 0; tried < 20; tried += 1) {
      const opened = await worker.evaluate(async () => {
        await chrome.action.setPopup({ popup: "popup.html" });
        return chrome.action.openPopup().then(
          () => true,
          () => false,
        );
      });
      if (opened) {
        await attach();
        return;
      }
      await Bun.sleep(100);
    }
    throw new Error("The toolbar popup could not be opened.");
  }

  const click = (selector: string): Promise<unknown> =>
    run(`document.querySelector(${JSON.stringify(selector)}).click(), 1`);

  async function text(selector: string): Promise<string> {
    return String(
      await run(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`),
    );
  }

  async function visible(selector: string): Promise<boolean> {
    const shown = await run(
      `!(document.querySelector(${JSON.stringify(selector)})?.closest('[hidden]'))`,
    );
    return shown === true;
  }

  async function waitText(
    selector: string,
    accept: (value: string) => boolean,
    seconds = 5,
  ): Promise<string> {
    const accepted = await poll(seconds * 10, 100, async () => {
      const value = await text(selector);
      return accept(value) ? value : undefined;
    });
    if (accepted === undefined) {
      throw new Error(`${selector} never showed the expected text; last: ${await text(selector)}`);
    }
    return accepted;
  }

  const start = (name: string): Promise<unknown> =>
    run(
      `document.querySelector('#name').value = ${JSON.stringify(name)}, document.querySelector('#start-form').requestSubmit(), 1`,
    );

  async function screenshot(file: string): Promise<void> {
    if (socketUrl === null) {
      throw new Error("Open the popup first.");
    }
    const reply = await send(socketUrl, "Page.captureScreenshot", { format: "png" });
    const data = reply.result?.data;
    if (data === undefined) {
      throw new Error("The popup gave no screenshot.");
    }
    await writeFile(file, Buffer.from(data, "base64"));
  }

  return { open, attach, run, click, text, visible, waitText, start, screenshot };
}

/** An export zip as read from disk: its entries in order, and its `steps.html`, `steps.md` and `steps.json`. */
export interface ExportZip {
  readonly path: string;
  readonly entries: ReadonlyMap<string, Uint8Array>;
  /**
   * `steps.html` without its script, which holds the report's templates as text: what the page shows, and its data.
   * The script is in `entries`, and `e2e/report-editor.e2e.ts` checks what it does.
   */
  readonly html: string;
  readonly markdown: string;
  readonly json: string;
}

export async function readExport(path: string): Promise<ExportZip> {
  const entries = readZip(await Bun.file(path).bytes());
  const text = (name: string): string => new TextDecoder().decode(entries.get(name));
  return {
    path,
    entries,
    html: text("steps.html").replace(/<script id="stepcapture-editor">.*?<\/script>/su, ""),
    markdown: text("steps.md"),
    json: text("steps.json"),
  };
}

const ExportShots = z.object({
  steps: z.array(
    z.object({ shot: z.string().nullable(), framedShot: z.string().nullable().optional() }),
  ),
});

/**
 * How `steps.html` departs from the rest of the zip: the data it holds is not `steps.json`, or its images, in order,
 * are not the zip's `shown`, each the file itself or its data URL. Empty when they match.
 */
function reportMismatch({ entries, html, json }: ExportZip, shown: readonly string[]): string {
  const data = /<script type="application\/json" id="stepcapture-steps">([^<]*)<\/script>/u.exec(
    html,
  )?.[1];
  const problems: string[] = [];
  if (data === undefined || JSON.stringify(JSON.parse(data)) !== JSON.stringify(JSON.parse(json))) {
    problems.push("steps.html does not hold steps.json");
  }
  const sources = [...html.matchAll(/<img\s+src="([^"]*)"/gu)].map((match) => match[1] ?? "");
  const same = sources.map((source, index) => {
    const file = shown[index] ?? "";
    const bytes = entries.get(file);
    if (source === file) {
      return true;
    }
    const type = file.endsWith(".png") ? "png" : "jpeg";
    return (
      bytes !== undefined &&
      source === `data:image/${type};base64,${Buffer.from(bytes).toString("base64")}`
    );
  });
  if (sources.length !== shown.length || same.includes(false)) {
    problems.push(
      `steps.html shows ${String(sources.length)} images, ${String(same.filter(Boolean).length)} of them the zip's, for ${String(shown.length)} in steps.json`,
    );
  }
  return problems.join("; ");
}

/**
 * What the zip holds beyond what it should, or lacks: `steps.html`, `steps.md` and `steps.json` at its root, then
 * each step's images as `steps.json` names them, its screenshot and the one with its element framed. `steps.md`
 * cites the framed one where there is one, `steps.html` shows the screenshot, the same bytes. Empty when they match.
 */
export function exportMismatch(zip: ExportZip): string {
  const { entries, markdown, json } = zip;
  const cited = [...markdown.matchAll(/!\[step \d+\]\(([^)]+)\)/gu)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
  const steps = ExportShots.parse(JSON.parse(json)).steps.flatMap(({ shot, framedShot }) =>
    shot === null ? [] : [{ shot, framed: framedShot ?? null }],
  );
  const shown = steps.map(({ shot }) => shot);
  const named = steps.map(({ shot, framed }) => framed ?? shot);
  const files = steps.flatMap(({ shot, framed }) =>
    framed === null || framed === shot ? [shot] : [shot, framed],
  );
  const expected = ["steps.html", "steps.md", "steps.json", ...files];
  const held = [...entries.keys()];
  return [
    ...(JSON.stringify(held) === JSON.stringify(expected)
      ? []
      : [`the zip holds ${held.join(",")}, not ${expected.join(",")}`]),
    ...(JSON.stringify(named) === JSON.stringify(cited)
      ? []
      : [`steps.json names ${named.join(",")}, steps.md cites ${cited.join(",")}`]),
    reportMismatch(zip, shown),
  ]
    .filter((problem) => problem !== "")
    .join("; ");
}

/** What a browser shows of a `steps.html` opened from the disk. */
export interface OpenedReport {
  /** The step sections. */
  readonly steps: number;
  readonly images: number;
  /** Images the browser decoded. */
  readonly loaded: number;
  /** Every request the page made but for itself and the files beside it. */
  readonly elsewhere: readonly string[];
  /** The page's console messages, a refusal of its Content-Security-Policy included. */
  readonly console: readonly string[];
  readonly text: string;
  /** Whether the page's script ran: it shows the toolbar, hidden in the page as written. */
  readonly editable: boolean;
}

/**
 * Writes the export's `steps.html` in a new folder, alone or with every file of the zip, opens it from `file://` in a
 * page of `context`, and reads what it shows once its images are decoded.
 */
export async function openReport(
  context: BrowserContext,
  zip: ExportZip,
  withFiles: boolean,
): Promise<OpenedReport> {
  const folder = await mkdtemp(join(tmpdir(), "stepcapture-report-"));
  for (const [name, data] of zip.entries) {
    if (withFiles || name === "steps.html") {
      await writeFile(join(folder, name), data);
    }
  }
  const page = await context.newPage();
  const requests: string[] = [];
  const messages: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("console", (message) => messages.push(`${message.type()}: ${message.text()}`));
  try {
    await page.goto(`file://${folder}/steps.html`);
    const shown = await page.evaluate(async () => {
      const images = [...document.images];
      for (const image of images) {
        image.loading = "eager";
      }
      await Promise.all(images.map((image) => image.decode().catch(() => null)));
      return {
        steps: document.querySelectorAll("article.step").length,
        images: images.length,
        loaded: images.filter((image) => image.naturalWidth > 0).length,
        text: document.body.innerText,
        editable: document.querySelector<HTMLElement>(".toolbar")?.hidden === false,
      };
    });
    return {
      ...shown,
      elsewhere: requests.filter((url) => !url.startsWith(`file://${folder}/`)),
      console: messages,
    };
  } finally {
    await page.close();
    await rm(folder, { recursive: true, force: true });
  }
}

/** `unzip -t` on the file, the zip as an unzip tool reads it: empty when it passes. */
export function unzipProblem(path: string): string {
  const run = Bun.spawnSync(["unzip", "-tq", path], { stdout: "pipe", stderr: "pipe" });
  return run.exitCode === 0 ? "" : `${run.stdout.toString()}${run.stderr.toString()}`;
}
