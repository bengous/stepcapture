// What names a chosen option beyond its text: codes, flags, links, ids and data attributes that hold the value,
// numbers that are the value rather than its rank, wrappers between the list and the option, a lone option, an
// option inside an option. And what the mask must leave alone around them.
import { typeIn, type Scenario } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

const OPTIONS = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Réservation</title>${STYLE}</head><body>
<h1>Réservation</h1>
<section id="s-year"><h2>Année de naissance</h2>
  <div role="combobox" id="year-field" aria-controls="year-list" aria-expanded="true" tabindex="0">Choisir</div>
  <div role="listbox" id="year-list" aria-label="Années">
    <div role="option" id="year-1986" data-value="1986">1986</div><div role="option" id="year-1987" data-value="1987">1987</div>
    <div role="option" id="year-1988" data-value="1988">1988</div><div role="option" id="year-1989" data-value="1989">1989</div>
  </div></section>
<section id="s-floor"><h2>Étage</h2>
  <ul role="listbox" id="floor-list" aria-label="Étages">
    <li role="option" tabindex="-1" data-value="21" class="MuiMenuItem-root">Floor 21</li><li role="option" tabindex="-1" data-value="22" class="MuiMenuItem-root">Floor 22</li><li role="option" tabindex="-1" data-value="23" class="MuiMenuItem-root">Floor 23</li>
  </ul></section>
<section id="s-city"><h2>Ville</h2>
  <div role="combobox" id="city-field" aria-controls="city-list" tabindex="0"><span class="city-display">Choisir une ville</span><input type="hidden" id="city-hidden" value=""></div>
  <div role="listbox" id="city-list" aria-label="Villes">
    <div role="option" id="opt-tokvar" title="Tokvar city" data-id="u-7f3aTOKVAR" data-code="tkvr" lang="tk" class="city city--tokvar"><img src="/none.png" alt="Tokvar crest" width="16" height="16"> <span>Tokvar</span></div>
    <div role="option" id="opt-zemblo" title="Zemblo city" data-id="u-91bcZEMBLO" data-code="zmbl" class="city city--zemblo" aria-describedby="desc-zemblo"><img src="/none.png" alt="Zemblo crest" width="16" height="16"> <span>Zemblo</span></div>
  </div><span id="desc-zemblo" hidden>Port de Zemblo-Sud</span></section>
<section id="s-air"><h2>Aéroport</h2>
  <div role="listbox" id="air-list" aria-label="Aéroports">
    <div class="wrap" data-airport="KRUVIL"><div role="option" id="air-0">Kruvil Intl</div></div>
    <div class="wrap" data-airport="PANDOR"><div role="option" id="air-1">Pandor Field</div></div>
  </div></section>
<section id="s-loose"><h2>Sans listbox</h2>
  <div class="menu"><div data-airport="ZRH-KLOTEN" class="wrap"><div role="option" aria-describedby="desc-zrh" id="oc1">Zurichberg</div></div><div data-airport="GVA-COINTRIN" class="wrap"><div role="option" aria-describedby="desc-gva" id="oc2">Genevois</div></div></div>
  <span id="desc-zrh" hidden>Aéroport Kloten</span><span id="desc-gva" hidden>Aéroport Cointrin</span></section>
<section id="s-lang"><h2>Langue</h2>
  <div role="listbox" aria-label="Langues"><a role="option" href="/lang/oxw" hreflang="oxw" id="lang-oxw">Oxwaldian</a> <a role="option" href="/lang/bry" hreflang="bry">Brylish</a></div></section>
<section id="sec-f"><h2 id="lbl-f">Pays de livraison</h2>
  <div class="solo"><div role="option" id="of1" aria-labelledby="lbl-f">Liechtenstein</div></div>
  <button id="after-f">Continuer vers le paiement</button></section>
<section id="sec-g"><h2>Menu imbriqué</h2>
  <div role="menu" id="menu-g"><div role="option" id="og1" data-x="SUB-ORANGE">Orange<div role="listbox"><div role="option" id="og1a" data-x="SUB-SANGUINE">Sanguine</div><div role="option" id="og1b" data-x="SUB-NAVEL">Navel</div></div></div><div role="option" id="og2" data-x="SUB-POMME">Pomme</div></div></section>
<section id="sec-grp"><h2>Films groupés</h2>
  <ul role="listbox" id="grp-list" aria-label="Films"><li class="grp"><div class="grp-head">Quorvantes</div><ul class="grp-ul"><li role="option" id="grp-0" class="grp-opt">Quaxeline</li><li role="option" id="grp-1" class="grp-opt">Quimbrelle</li></ul></li><li class="grp"><div class="grp-head">Brelandes</div><ul class="grp-ul"><li role="option" id="grp-2" class="grp-opt">Braskovane</li></ul></li></ul>
  <ul role="listbox" id="zone-list" aria-label="Zones"><li role="group" aria-label="Zone Tharvique" data-group="THARVIQ"><strong>Zone Tharvique</strong><ul><li role="option" id="zone-0">Tharvelle</li><li role="option" id="zone-1">Thormesse</li></ul></li><li role="group" aria-label="Zone Ombrelle" data-group="OMBRELL"><strong>Zone Ombrelle</strong><ul><li role="option" id="zone-2">Ombrinade</li></ul></li></ul>
  <div role="listbox" id="port-list" aria-label="Ports"><div class="pgrp"><h3>Vexlandie</h3><div role="option" id="port-0">Vexportal</div><div role="option" id="port-1">Vexhavre</div></div><div class="pgrp"><h3>Morlandie</h3><div role="option" id="port-2">Morportal</div></div></div>
  <button id="after-grp">Valider les films</button></section>
<section id="sec-panel"><h2>Formule</h2>
  <div id="panel-n" class="card"><p>Choisissez votre formule ici</p><div class="plans"><div role="option" id="on1" aria-labelledby="panel-n">Premiumissime</div><div role="option" id="on2">Basiquement</div></div>
  <span id="click-n">Aide sur les formules</span></div></section>
<section id="sec-cards"><h2>Offres</h2>
  <div class="offers"><div id="card-q" class="offer"><p>Offre Quintale</p><div role="listbox" aria-label="Quantité"><div role="option">1</div><div role="option">2</div></div><div role="option" id="pick-q" aria-labelledby="card-q">Choisir</div></div><div id="card-r" class="offer"><p>Offre Rondale</p><div role="listbox" aria-label="Quantité"><div role="option">1</div><div role="option">2</div></div><div role="option" id="pick-r" aria-labelledby="card-r">Choisir</div></div></div></section>
<section id="sec-watch"><h2>Montres</h2>
  <div class="cards"><div id="watch-1" class="card"><h3>Kelvarix Prestige</h3><p>Prix 249 CHF</p><div role="option" id="pick-w1" aria-labelledby="watch-1">Sélectionner</div></div><div id="watch-2" class="card"><h3>Dorvane Classic</h3><p>Prix 99 CHF</p><div role="option" id="pick-w2" aria-labelledby="watch-2">Sélectionner</div></div></div>
  <button id="after-watch">Continuer vers la montre</button></section>
<section id="sec-nick"><h2>Surnom</h2>
  <label for="nick">Surnom</label> <input id="nick"> <button id="nick-echo" class="echo">Badge du surnom</button></section>
<section id="summary"><h2>Résumé</h2><p id="sum"></p><button id="go">Continuer</button></section>
<script>
const say = (t) => { document.querySelector('#sum').textContent += t + ' | '; };
document.querySelectorAll('#year-list [role=option]').forEach((o) => o.addEventListener('click', () => {
  const f = document.querySelector('#year-field'); f.textContent = o.textContent; f.dataset.year = o.dataset.value; say('Année ' + o.textContent);
}));
document.querySelectorAll('#floor-list [role=option]').forEach((o) => o.addEventListener('click', () => { o.setAttribute('aria-selected', 'true'); }));
document.querySelectorAll('#city-list [role=option]').forEach((o) => o.addEventListener('click', () => {
  const f = document.querySelector('#city-field');
  f.setAttribute('aria-activedescendant', o.id); f.dataset.uid = o.dataset.id;
  f.className = 'field ' + [...o.classList].filter((c) => c !== 'city').join(' ');
  f.querySelector('.city-display').textContent = o.textContent.trim();
  document.querySelector('#city-hidden').setAttribute('value', o.dataset.code.toUpperCase());
}));
document.querySelector('#nick').addEventListener('input', (e) => {
  const v = e.target.value; document.querySelector('#nick-echo').className = 'echo city--zemblo ' + v.slice(0, 4) + '\\uFEFF' + v.slice(4);
});
document.querySelectorAll('#s-lang a').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); }));
</script></body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [["/options", OPTIONS]];

export const scenarios: readonly Scenario[] = [
  {
    id: "options",
    where: "trap",
    start: "/options",
    catches:
      "What names a chosen option beyond its text (#44, #45): a number that is the value (Floor 22, 1988, first " +
      "round of #45, and its neighbours' numbers, which give it by elimination), codes, ids, classes, image alt, a link's href; a wrapper's attribute and a description outside " +
      "a list with no listbox (#51); an option inside an option (#58, first round); a lone option whose heading " +
      "and next button must stay readable (#58, first round over-masked them); the heading and the name of an option's " +
      "group (#46); a panel an option names that holds its whole list, which must stay readable (#67); a typed value " +
      "the page writes into a class with U+FEFF in it once an option was chosen (#82); a card an option names " +
      "that holds another list's options, masked as the option's (PR #94, first round read it as a panel); a card " +
      "picker whose card holds a heading and labels its option (#97).",
    alsoIn: "e2e/choice-mask.e2e.ts",
    secrets: [
      "1988",
      /data-value="19(?:87|89)"|year-19(?:87|89)/u,
      /data-value="2[123]"|='22'/u,
      "Floor 22",
      /zemblo/iu,
      "zmbl",
      "91bc",
      "PANDOR",
      "Pandor Field",
      "ZRH-KLOTEN",
      "Kloten",
      "Zurichberg",
      /oxw/iu,
      "Oxwaldian",
      "Liechtenstein",
      "SUB-SANGUINE",
      "SUB-ORANGE",
      "Sanguine",
      "Quimbrelle",
      "Quorvantes",
      "Brelandes",
      "Tharvique",
      "THARVIQ",
      "Ombrelle",
      "OMBRELL",
      "Vexlandie",
      "Morlandie",
      "Premiumissime",
      "Basiquement",
      "Velquorine",
      /Velq\s*uorine/u,
      "Quintale",
      "Rondale",
      "Kelvarix",
      "Dorvane",
      "249 CHF",
    ],
    visible: [
      "Pays de livraison",
      "Continuer vers le paiement",
      "Réservation",
      "Valider les films",
      "Choisissez votre formule ici",
      "Aide sur les formules",
      "Badge du surnom",
      "Continuer vers la montre",
    ],
    minSteps: 21,
    run: async ({ page, act, settled }) => {
      for (const [label, selector] of [
        ["year-1988", "year-1988"],
        ["floor-22", "floor-list li:nth-child(2)"],
        ["zemblo", "opt-zemblo span"],
        ["city-field", "city-field"],
        ["pandor", "air-1"],
        ["zurichberg", "oc1"],
        ["oxwaldian", "lang-oxw"],
        ["liechtenstein", "of1"],
        ["after-f", "after-f"],
        ["sanguine", "og1a"],
        ["quimbrelle", "grp-1"],
        ["tharvelle", "zone-0"],
        ["vexportal", "port-0"],
        ["after-grp", "after-grp"],
        ["premiumissime", "on1"],
        ["click-n", "click-n"],
        ["pick-q", "pick-q"],
        ["pick-w1", "pick-w1"],
        ["after-watch", "after-watch"],
      ] as const) {
        await act(label, page.locator(`#${selector}`));
      }
      await typeIn(page.locator("#nick"), "Velquorine");
      await act("nick-echo", page.locator("#nick-echo"));
      await act("go", page.locator("#go"));
      await settled();
    },
  },
];
