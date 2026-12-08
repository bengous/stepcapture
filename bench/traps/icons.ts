// Clicks on drawings: an icon alone in a span, in a button, from a sprite; a bar of a chart, a region of a map, a
// star of a rating, in a block and in a span that wraps it; an icon alone in a wide table cell, alone in a wide block,
// its listener on the drawing; the × of a chip. What `xpaths.txt` says of each is whether a
// replay clicking the centre of the first XPath reaches what the tester clicked.
import { type Scenario, typeIn } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

const SQ = `<path d="M1 1h8v8H1z"></path>`;
const X = `<path d="M1 1l8 8M9 1l-8 8" stroke="black" stroke-width="2"></path>`;

const ICONS = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Icônes</title>${STYLE}
<style>svg{vertical-align:middle} .bar{fill:steelblue} .region{fill:#ccc;stroke:#333} td.act{width:300px}</style></head><body>
<h1>Icônes et dessins</h1>
<button id="b1" aria-label="Supprimer"><svg viewBox="0 0 10 10" width="30" height="30">${SQ}</svg></button>
<span id="s1" title="Modifier"><svg viewBox="0 0 10 10" width="30" height="30"><g>${SQ}</g></svg></span>
<svg style="display:none"><symbol id="ico" viewBox="0 0 10 10">${SQ}</symbol></svg>
<span id="u1" title="Sprite"><svg width="30" height="30"><use href="#ico"></use></svg></span>
<h2>Graphique</h2>
<div id="chart" style="width:420px"><svg width="400" height="160" viewBox="0 0 400 160">
<rect class="bar" x="10" y="80" width="50" height="80"></rect><rect class="bar" x="90" y="40" width="50" height="120"></rect>
<rect class="bar" x="170" y="20" width="50" height="140"></rect><rect class="bar" aria-label="Avril: 30" x="250" y="110" width="50" height="50"></rect>
<rect class="bar" x="330" y="60" width="50" height="100"></rect>
</svg></div>
<h2>Carte</h2>
<div id="map"><svg width="300" height="80" viewBox="0 0 300 80"><path class="region" data-name="Valais" d="M0 0h140v80H0z"></path><path class="region" data-name="Geneve" d="M160 0h140v80H160z"></path></svg></div>
<h2>Note</h2>
<div id="rating"><svg width="60" height="12" viewBox="0 0 60 12"><path d="M0 0h10v12H0z"></path><path d="M12 0h10v12H12z"></path><path d="M24 0h10v12H24z"></path><path d="M36 0h10v12H36z"></path><path d="M48 0h10v12H48z"></path></svg></div>
<p>Votre avis : <span id="stars"><svg width="60" height="12" viewBox="0 0 60 12"><path d="M0 0h10v12H0z"></path><path d="M12 0h10v12H12z"></path><path d="M24 0h10v12H24z"></path><path d="M36 0h10v12H36z"></path><path d="M48 0h10v12H48z"></path></svg></span></p>
<h2>Pièce jointe</h2>
<div id="attachment"><svg class="del" viewBox="0 0 10 10" width="20" height="20">${SQ}</svg></div>
<h2>Étiquettes</h2>
<label for="tag">Étiquette</label> <input id="tag"> <div id="tags"></div>
<h2>Tableau</h2>
<label for="nom">Nom</label> <input id="nom"> <button id="add">Ajouter</button>
<table id="t"><thead><tr><th>Nom</th><th>Action</th></tr></thead><tbody></tbody></table>
<div id="log"></div>
<script>
const x = '<svg class="x" viewBox="0 0 10 10" width="16" height="16">${X}</svg>';
document.querySelector('#tag').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return; e.preventDefault();
  const chip = document.createElement('span'); chip.className = 'chip'; chip.innerHTML = e.target.value + ' ' + x;
  chip.querySelector('svg').addEventListener('click', () => chip.remove());
  document.querySelector('#tags').append(chip); e.target.value = '';
});
document.querySelector('#add').addEventListener('click', () => {
  const v = document.querySelector('#nom').value; const tr = document.createElement('tr');
  tr.innerHTML = '<td>' + v + '</td><td class="act"><span class="edit" title="Modifier ' + v + '" data-person="' + v + '">' + x + '</span></td>';
  document.querySelector('#t tbody').append(tr);
});
document.querySelector('#attachment svg').addEventListener('click', () => { document.querySelector('#attachment').dataset.removed = '1'; });
document.addEventListener('click', (e) => { document.querySelector('#log').textContent = 'clic ' + e.target.localName; });
</script></body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [["/icons", ICONS]];

export const scenarios: readonly Scenario[] = [
  {
    id: "icons",
    where: "trap",
    start: "/icons",
    catches:
      "A click on a drawing recorded on what a replay can reach (#39, #56): an icon alone (its span), a bar of a " +
      "chart and a region of a map (themselves, not the chart: #56 first round), a star of a rating in a block or " +
      "in a span around it, an icon alone in a wide block (#69), the × of a chip, an edit icon in a row named by a " +
      "value typed (masked).",
    alsoIn: "e2e/context.e2e.ts",
    secrets: ["Pipit-Row-6601", "Twite-Tag-6602"],
    visible: ["Supprimer"],
    minSteps: 12,
    run: async ({ page, act, settled }) => {
      await act("button-icon", page.locator("#b1 svg path"));
      await act("span-icon", page.locator("#s1 svg path"));
      await act("sprite", page.locator("#u1 svg"));
      await act("bar-2", page.locator("#chart rect").nth(1));
      await act("bar-5", page.locator("#chart rect").nth(4));
      await act("bar-named", page.locator("#chart rect").nth(3));
      await act("region-geneve", page.locator("[data-name=Geneve]"));
      await act("star-4", page.locator("#rating path").nth(3));
      await act("star-4-span", page.locator("#stars path").nth(3));
      await act("block-icon", page.locator("#attachment path"));
      await typeIn(page.locator("#tag"), "Twite-Tag-6602");
      await page.keyboard.press("Enter");
      await typeIn(page.locator("#nom"), "Pipit-Row-6601");
      await act("add", page.locator("#add"));
      await act("row-edit", page.locator("#t .edit svg path"));
      await act("chip-x", page.locator("#tags svg path"));
      await settled();
    },
  },
];
