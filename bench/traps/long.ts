// Long texts typed with the mask on: 300 lines in an editor, about 25,000 characters, which the page repeats. On
// main before #58 the masking pattern built from them was refused by Chromium past about 6,000 characters and every
// later step was lost, silently.
import { insertIn, type Scenario } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

const LINES = Array.from(
  { length: 300 },
  (_, index) => `ligne ${String(index)} du rapport mot${String(index)}x quelques mots de plus`,
);
const MARKED = "Longline-Secret-7701";

const LONG = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Rapport</title>${STYLE}</head><body>
<h1>Rapport</h1>
<label id="ed-label">Rapport</label><div id="ed" class="ed" contenteditable="true" aria-labelledby="ed-label" style="max-height:120px;overflow:auto;width:600px;white-space:pre-wrap"></div>
<button id="b1">Un</button> <button id="b2">Deux</button> <button id="b3">Trois</button>
<p id="out" style="max-height:60px;overflow:hidden"></p>
<script>
document.querySelector('#b1').addEventListener('click', () => {
  const lines = document.querySelector('#ed').innerText.split('\\n').filter((line) => line.includes('Longline'));
  document.querySelector('#out').textContent = 'Retenu : ' + lines.join(' ');
});
</script></body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [["/long", LONG]];

export const scenarios: readonly Scenario[] = [
  {
    id: "long",
    where: "trap",
    start: "/long",
    catches:
      "300 lines typed in an editor, then three clicks: the clicks must still be steps (#49: on main before #58, " +
      "none was) and the line the page repeats must stay masked.",
    alsoIn: "e2e/typing.e2e.ts (4,000 words pasted in a text area)",
    secrets: [MARKED],
    visible: ["Trois"],
    minSteps: 5,
    run: async ({ page, act, settled }) => {
      const text = [...LINES.slice(0, 150), `fin ${MARKED} fin`, ...LINES.slice(150)].join("\n");
      await insertIn(page.locator("#ed"), text);
      await act("b1", page.locator("#b1"));
      await act("b2", page.locator("#b2"));
      await act("b3", page.locator("#b3"));
      await settled();
    },
  },
];
