// A typed value the page repeats in another Unicode form: decomposed, in capitals without accents or with a letter
// whose capital is two (`ß`) or another letter's (`ı`), with a ligature, in full width, with invisible characters
// inserted, with another dash for its hyphen, and in scripts whose vowels are combining marks (Hindi, Thai, marks
// typed out of their canonical order, a sara am with its nikhahit before the tone mark). A value whose letters without
// their accents are under the floor (Yoruba, a short vowelled Arabic word) must leave ordinary words that hold those
// letters readable. A value split across elements, a shorter value typed in one of its pieces, is masked whole in the
// DOM block.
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
  ["sz", "Straße-Nord", ["STRASSE-NORD", "Strasse \u2013 Nord"]],
  ["tr", "Işıklar", ["IŞIKLAR"]],
  [
    "dash",
    "Müller-Lindenau",
    ["MÜLLER \u2010 LINDENAU", "Müller\u2011Lindenau", "Müller \u2212 Lindenau"],
  ],
  // ป, the tone mark, then the vowel below: the order a Thai keyboard accepts; the page writes it in NFC.
  [
    "thai",
    "\u0E1B\u0E48\u0E38\u0E21 \u0E01\u0E14",
    ["\u0E1B\u0E48\u0E38\u0E21 \u0E01\u0E14".normalize("NFC")],
  ],
  // น้ำใจ and ນ້ຳໃຈ typed (tone mark, then sara am); the page writes the sara am's nikhahit before the tone mark.
  ["am", "\u0E19\u0E49\u0E33\u0E43\u0E08 5512", ["\u0E19\u0E4D\u0E49\u0E32\u0E43\u0E08 5512"]],
  ["laoam", "\u0E99\u0EC9\u0EB3\u0EC3\u0E88 6613", ["\u0E99\u0ECD\u0EC9\u0EB2\u0EC3\u0E88 6613"]],
  ["yo", "ẹ̀ṣẹ̀".normalize("NFC"), ["Ẹ̀ṢẸ̀".normalize("NFC"), "these presence"]],
  ["arv", "مِنْ", ["مِنْ", "ضمن الأمن"]],
  ["first", "Jeanne", ["Jeanne"]],
  ["split", "Jeanne-Pierrette Dumontel", ["<b>Jeanne</b>-Pierrette Dumontel"]],
];

// The forms that hold other words than the value, which must stay readable.
const ORDINARY = new Set(["these presence", "ضمن الأمن"]);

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

export const scenarios: readonly Scenario[] = [
  {
    id: "unicode",
    where: "trap",
    start: "/unicode",
    catches:
      "A value repeated in another Unicode form (#50), or with invisible characters (#43), and values in scripts " +
      "whose vowels are marks, which a fold that drops every mark shrinks under the floor (#58, first round); " +
      "ß and ı in capitals (#61, #72), another dash (#72), marks out of order (#80), a Thai or Lao sara am with " +
      "its nikhahit before the tone mark (#92), a key under the floor once folded masking ordinary words (#66), a " +
      "value split across elements with a shorter one in a piece.",
    alsoIn: "e2e/typing.e2e.ts (NFD and capitals of an editor's title), src/mask/fold.test.ts",
    secrets: [
      ...CASES.flatMap(([, value, forms]) => [
        value,
        ...forms.filter((form) => !ORDINARY.has(form) && !form.includes("<")),
      ]),
      "Pierrette Dumontel",
    ],
    known: [],
    visible: ["Afficher", "Terminer", ...ORDINARY],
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
