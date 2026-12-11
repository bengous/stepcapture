// Typing and choosing inside shadow roots, and the page repeating it outside them.
import { type Scenario, typeIn } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

const SHADOW = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Ombres</title>${STYLE}</head><body>
<h1>Ombres</h1>
<div class="cols"><div>
<h3>Éditeur imbriqué</h3><div id="h1"></div>
<h3>Champ</h3><div id="h2"></div>
<h3>Liste</h3><div id="h4"></div>
<h3>Racine fermée</h3><div id="hc"></div>
</div><div><h3>Échos</h3><ul id="echo"></ul><h3>Autre ombre</h3><div id="h3"></div></div></div>
<button id="pub">Publier</button> <button id="fin">Fin</button>
<script>
const echo3 = document.getElementById('h3').attachShadow({ mode: 'open' }); echo3.innerHTML = '<ul></ul>';
const vals = {};
const r1 = document.getElementById('h1').attachShadow({ mode: 'open' }); r1.innerHTML = '<div id="h1b"></div>';
const r1b = r1.getElementById('h1b').attachShadow({ mode: 'open' });
r1b.innerHTML = '<div contenteditable="true" aria-label="Editeur imbrique" class="ed" style="border:1px solid #888;min-height:24px;width:300px"></div>';
const ed = r1b.querySelector('div'); ed.addEventListener('input', () => { vals.ed = ed.innerText.trim(); });
const r2 = document.getElementById('h2').attachShadow({ mode: 'open' }); r2.innerHTML = '<label>Nom ombre <input id="in" aria-label="Champ ombre"></label>';
const inp = r2.getElementById('in'); inp.addEventListener('input', () => { vals.inp = inp.value; });
const rc = document.getElementById('hc').attachShadow({ mode: 'closed' });
rc.innerHTML = '<div contenteditable="true" aria-label="Editeur ferme" style="border:1px solid #888;min-height:24px;width:300px"></div>';
const edc = rc.querySelector('div'); edc.addEventListener('input', () => { vals.edc = edc.innerText.trim(); });
window.closedEditor = edc;
const r4 = document.getElementById('h4').attachShadow({ mode: 'open' });
r4.innerHTML = '<button id="cb" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="lb" aria-label="Choix ombre">Choisir</button>'
  + '<ul id="lb" role="listbox" hidden>' + ['Option-Alpha-3301', 'Option-Beta-3302', 'Option-Gamma-3303'].map((o, i) => '<li role="option" id="o' + i + '">' + o + '</li>').join('') + '</ul>';
const cb = r4.getElementById('cb'), lb = r4.getElementById('lb'); const opts = [...lb.children];
const choose = (i) => { const v = opts[i].textContent; cb.textContent = v; vals.choice = v; lb.hidden = true; cb.setAttribute('aria-expanded', 'false'); };
cb.addEventListener('click', () => { lb.hidden = !lb.hidden; cb.setAttribute('aria-expanded', String(!lb.hidden)); });
opts.forEach((o, i) => o.addEventListener('click', () => choose(i)));
document.getElementById('pub').onclick = () => {
  for (const v of Object.values(vals)) {
    const li = document.createElement('li'); li.innerHTML = '<span></span> <button>Voir</button>'; li.firstChild.textContent = v;
    li.lastChild.setAttribute('aria-label', 'Voir ' + v); document.getElementById('echo').append(li);
    const l3 = document.createElement('li'); l3.textContent = 'Ombre: ' + v; echo3.querySelector('ul').append(l3);
  }
};
</script></body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [["/shadow", SHADOW]];

export const scenarios: readonly Scenario[] = [
  {
    id: "shadow",
    where: "trap",
    start: "/shadow",
    catches:
      "An editor two open shadow roots deep, a field and a listbox in an open shadow root, their values repeated " +
      "outside and in another shadow root (#43: an editor in a shadow root made no step and its text leaked).",
    alsoIn: "e2e/typing.e2e.ts (one editor in an open shadow root), e2e/context.e2e.ts",
    secrets: ["Ombre-Imbriquee-4401", "Ombre-Champ-4402", "Option-Beta-3302"],
    known: [
      {
        secret: "Ombre-Fermee-4403",
        why: "a closed shadow root is out of the recorder's reach, declared in docs/masking.md",
      },
    ],
    visible: ["Publier", "Fin"],
    minSteps: 6,
    run: async ({ page, act, settled }) => {
      await typeIn(page.locator("#h1 >> [aria-label='Editeur imbrique']"), "Ombre-Imbriquee-4401");
      await typeIn(page.locator("#h2 >> #in"), "Ombre-Champ-4402");
      await page.locator("#h4 >> #cb").click();
      await page.locator("#h4 >> #o1").click();
      await page.evaluate(() => {
        (window as unknown as { closedEditor: HTMLElement }).closedEditor.focus();
      });
      await page.keyboard.type("Ombre-Fermee-4403", { delay: 15 });
      await act("publish", page.locator("#pub"));
      await settled();
      for (const [index] of [0, 1, 2].entries()) {
        await act(`echo-${String(index)}`, page.locator("#echo button").nth(index));
      }
      await act("end", page.locator("#fin"));
    },
  },
];
