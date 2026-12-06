// A typed value the page repeats in another Unicode form: decomposed, in capitals without accents, with a ligature,
// in full width, with invisible characters inserted, and in scripts whose vowels are combining marks (Hindi, Thai).
import { insertIn, type Scenario } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

/** id, value typed, the forms the page shows it in. */
const CASES: readonly (readonly [string, string, readonly string[]])[] = [
  ["cafe", "Café Crème", ["CAFE CREME", "Café Crème".normalize("NFD"), "avant-café crème-après"]],
  ["lig", "financière", ["ﬁnancière", "xﬁnancièrey", "FINANCIERE"]],
  ["half", "½ litre", ["1⁄2 litre", "avant ½ litre après"]],
  ["ko", "남궁민수", ["남궁민수".normalize("NFD"), "x남궁민수y"]],
  ["hi", "दिल्ली", ["दिल्ली", "नई दिल्ली शहर"]],
  ["th", "สุดา", ["สุดา", "คุณสุดา"]],
  ["ar", "مُحَمَّد", ["مُحَمَّد", "محمد"]],
  ["fw", "ABCD123", ["ＡＢＣＤ１２３", "ａｂｃｄ１２３"]],
  ["kg", "25 kg", ["25 ㎏", "poids 25 ㎏ net"]],
  ["case", "Dupontel", ["DUPONTEL", "dupontel", "M. Dupontel-Durand"]],
  ["el", "Οδυσσεύς", ["ΟΔΥΣΣΕΥΣ", "οδυσσευς"]],
  ["sp", "Rue   du  Lac 12", ["rue du lac 12", "RUE DU LAC 12"]],
  ["nbsp", "Chemin des Crêtes", ["Chemin des Crêtes", "CHEMIN DES CRETES"]],
  ["zw", "Message-Zwsp-6601", ["Message​-Zwsp-6601", "Message-Zwsp⁠-6601"]],
  ["shy", "Hyphenation-7702", ["Hyphen­ation-7702", "﻿Hyphenation-7702"]],
  ["sz", "Straße-Nord", ["STRASSE-NORD"]],
  ["tr", "Işıklar", ["IŞIKLAR"]],
];

const UNICODE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Formulaire</title>${STYLE}</head><body>
<h1>Unicode</h1><div class="cols"><form onsubmit="return false">
${CASES.map(([id]) => `<label for="f-${id}">${id}</label><input id="f-${id}">`).join("\n")}
<button id="show" type="button">Afficher</button></form>
<div id="sum" hidden><h2>Répétitions</h2><ul>
${CASES.flatMap(([id, , forms]) => forms.map((form, index) => `<li><button id="r-${id}-${String(index)}">${form}</button></li>`)).join("\n")}
</ul><button id="end">Terminer</button></div></div>
<script>document.querySelector('#show').addEventListener('click', () => { document.querySelector('#sum').hidden = false; });</script>
</body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [["/unicode", UNICODE]];

const LIMITS = new Set(["sz", "tr"]);

export const scenarios: readonly Scenario[] = [
  {
    id: "unicode",
    where: "trap",
    start: "/unicode",
    catches:
      "A value repeated in another Unicode form (#50), or with invisible characters (#43), and values in scripts " +
      "whose vowels are marks, which a fold that drops every mark shrinks under the floor (#58, first round).",
    alsoIn: "e2e/typing.e2e.ts (NFD and capitals of an editor's title), src/mask/fold.test.ts",
    secrets: CASES.filter(([id]) => !LIMITS.has(id)).flatMap(([, value, forms]) => [
      value,
      ...forms,
    ]),
    known: [
      { secret: "Straße-Nord", why: "ß written SS by the page (#72)" },
      { secret: "STRASSE-NORD", why: "ß written SS by the page (#72)" },
      { secret: "Işıklar", why: "Turkish dotless i in capitals, declared" },
      { secret: "IŞIKLAR", why: "Turkish dotless i in capitals, declared" },
    ],
    visible: ["Afficher", "Terminer"],
    minSteps: 2 + CASES.length,
    run: async ({ page, settled }) => {
      for (const [id, value] of CASES) {
        await insertIn(page.locator(`#f-${id}`), value);
      }
      await page.locator("#show").click();
      await settled();
      for (const [id, , forms] of CASES) {
        for (const [index] of forms.entries()) {
          await page.locator(`#r-${id}-${String(index)}`).click();
          await Bun.sleep(650);
        }
      }
      await page.locator("#end").click();
    },
  },
];
