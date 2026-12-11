// What the page repeats of a value once it is typed: in its text, the document's title, a button's name, title and
// data attributes, a table cell, a chip. Each field has its own value, so that a leak names the field it came from.
import { insertIn, type Scenario, typeIn } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

const ECHO = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Profil</title>${STYLE}</head><body>
<h1>Profil</h1>
<div class="cols"><form id="form" onsubmit="return false">
  <label for="nick">Pseudo</label><input id="nick">
  <label for="bio">Bio</label><textarea id="bio" rows="2"></textarea>
  <label id="note-label">Note</label><div id="note" class="ed" contenteditable="true" aria-labelledby="note-label"></div>
  <label id="chat-label">Message (Entrée envoie)</label><div id="chat" class="ed" contenteditable="true" aria-labelledby="chat-label">​</div>
  <label id="ck-label">Texte riche</label><div id="ck" class="ed" contenteditable="true" aria-labelledby="ck-label"><p>⁠</p></div>
  <label for="tag">Étiquettes (Entrée ajoute)</label><div><span id="chips"></span><input id="tag"></div>
  <label for="city">Ville</label><input id="city">
  <p id="hint">Votre code d'accès : Dunlin-Code-2187</p>
  <label for="code">Code</label><input id="code">
  <label for="short">Initiales</label><input id="short">
  <button id="show" type="button">Afficher le résumé</button>
</form>
<div id="summary" hidden><h2>Résumé</h2>
  <p id="hello"></p><p id="bio-echo"></p>
  <button id="greet">Saluer</button>
  <table><tr><th>Champ</th><th>Valeur</th></tr><tr><td>Note</td><td id="note-cell"></td></tr><tr><td>Ville</td><td id="city-cell"></td></tr></table>
  <button id="note-open">Ouvrir la note</button>
  <ul id="messages"></ul><p id="published"></p><p id="initials"></p>
  <button id="done">Terminer</button>
</div></div>
<script>
const $ = (s) => document.querySelector(s);
$('#chat').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const text = $('#chat').innerText.replace(/\\u200B/g, '').trim();
  const item = document.createElement('li');
  item.innerHTML = '<span></span> <button class="reply"></button>';
  item.firstChild.textContent = text;
  item.lastChild.textContent = 'Répondre';
  item.lastChild.setAttribute('aria-label', 'Répondre à ' + text);
  $('#messages').append(item);
  $('#chat').textContent = '\\u200B';
});
$('#tag').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.target.value === '') return;
  event.preventDefault();
  const chip = document.createElement('span'); chip.className = 'chip'; chip.textContent = event.target.value;
  $('#chips').append(chip); event.target.value = '';
});
$('#show').addEventListener('click', () => {
  const nick = $('#nick').value;
  document.title = 'Profil de ' + nick;
  $('#hello').textContent = 'Bonjour ' + nick;
  $('#greet').setAttribute('aria-label', 'Saluer ' + nick);
  $('#greet').title = nick;
  $('#bio-echo').textContent = $('#bio').value;
  $('#note-cell').textContent = $('#note').innerText.trim();
  $('#note-open').dataset.note = $('#note').innerText.trim();
  $('#city-cell').textContent = $('#city').value;
  $('#published').textContent = $('#ck').innerText.replace(/\\u2060/g, '').trim();
  $('#initials').textContent = 'Initiales : ' + $('#short').value;
  $('#summary').hidden = false;
});
</script></body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [["/echo", ECHO]];

export const scenarios: readonly Scenario[] = [
  {
    id: "echo",
    where: "trap",
    start: "/echo",
    catches:
      "A typed value the page repeats elsewhere: title, a button's name, title and data attribute, a cell, a chip " +
      "followed at once by another field (#32), a chat that sends on Enter from an editor holding a zero-width space " +
      "and a rich editor's U+2060 filler (#43).",
    alsoIn: "e2e/echo.e2e.ts, e2e/typing.e2e.ts, e2e/shot-widgets.e2e.ts",
    secrets: [
      "Kestrel-Nick-4410",
      "Heron-Bio-5521",
      "Plover-Note-6632",
      "Osprey-Chat-7743",
      "Grebe-Rich-8854",
      "Avocet-Chip-9965",
      "Curlew-City-1076",
    ],
    known: [
      { secret: "Dunlin-Code-2187", why: "the page shows it before it is typed (#70)" },
      { secret: "Emu", why: "under four characters, the floor docs/masking.md declares" },
    ],
    visible: ["Profil", "Afficher le résumé", "Terminer"],
    minSteps: 14,
    run: async ({ page, settled, act }) => {
      await typeIn(page.locator("#nick"), "Kestrel-Nick-4410");
      await typeIn(page.locator("#bio"), "Heron-Bio-5521\nligne deux");
      await typeIn(page.locator("#note"), "Plover-Note-6632");
      await page.locator("#chat").click();
      await page.keyboard.press("End");
      await page.keyboard.type("Osprey-Chat-7743", { delay: 15 });
      await page.keyboard.press("Enter");
      await page.locator("#ck p").click();
      await page.keyboard.press("End");
      await page.keyboard.type("Grebe-Rich-8854", { delay: 15 });
      await typeIn(page.locator("#tag"), "Avocet-Chip-9965");
      await page.keyboard.press("Enter");
      await typeIn(page.locator("#city"), "Curlew-City-1076");
      await insertIn(page.locator("#code"), "Dunlin-Code-2187");
      await typeIn(page.locator("#short"), "Emu");
      await act("show", page.locator("#show"));
      await settled();
      await act("greet", page.locator("#greet"));
      await act("reply", page.locator("#messages .reply"));
      await act("note-cell", page.locator("#note-cell"));
      await act("note-open", page.locator("#note-open"));
      await act("city-cell", page.locator("#city-cell"));
      await act("chip", page.locator("#chips .chip"));
      await act("published", page.locator("#published"));
      await act("done", page.locator("#done"));
    },
  },
];
