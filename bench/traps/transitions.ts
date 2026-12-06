// A typed field left by what changes the page: a view transition that keeps the old view on screen, an inline edit
// that replaces the field by its text, a field replaced by a read-only copy. The text holds no value; what this
// scenario is for is the screenshots, which `compare` reads for covers.
import { type Scenario, typeIn } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

const TRANSITIONS = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Connexion</title>${STYLE}
<style>
::view-transition-old(root){animation:vt-old 1500ms step-end both}
::view-transition-new(root){animation:vt-new 1500ms step-end both}
@keyframes vt-old{from{opacity:1}to{opacity:0}}@keyframes vt-new{from{opacity:0}to{opacity:1}}
.green{background:#2f9e44;color:#fff;width:600px;padding:10px}
.f{display:block;width:260px;height:30px;padding:4px 8px;border:1px solid #888;box-sizing:border-box;font:16px sans-serif}
</style></head><body>
<h1>Connexion</h1>
<div id="app"><label for="name">Nom</label><input id="name" class="f"><button id="next" type="button">Suivant</button></div>
<script>
const next = () => {
  document.querySelector('#app').innerHTML = '<div class="green">Produits : sac, lampe, t-shirt</div>'
    + '<h2>Titre</h2><div id="cell"><input id="title" class="f"></div>'
    + '<h2>Relecture</h2><div id="cell2"><input id="review" class="f"></div><button id="check" type="button">Relire</button>'
    + '<button id="other" type="button">Autre</button>';
  document.querySelector('#title').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const shown = document.createElement('div'); shown.className = 'f'; shown.textContent = event.target.value;
    document.querySelector('#cell').replaceChildren(shown);
  });
  document.querySelector('#check').addEventListener('click', () => {
    const copy = document.createElement('input'); copy.className = 'f'; copy.readOnly = true; copy.value = document.querySelector('#review').value;
    document.querySelector('#cell2').replaceChildren(copy);
  });
};
document.querySelector('#name').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  document.startViewTransition ? document.startViewTransition(next) : next();
});
</script></body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [["/transitions", TRANSITIONS]];

export const scenarios: readonly Scenario[] = [
  {
    id: "transitions",
    where: "trap",
    start: "/transitions",
    catches:
      "A field left by Enter inside a view transition that holds the old view 1.5 s, and a click 300 ms later: a " +
      "rule that removed a cover when the next capture looked the same showed the value (#55, first round). The " +
      "click's own image shows it on main too (#60). Then an inline edit and a field " +
      "replaced by a read-only copy, whose covers must stay.",
    alsoIn: "e2e/shot-route.e2e.ts",
    secrets: ["Sandpiper-Vt-5501", "Turnstone-Title-5502", "Knot-Review-5503"],
    minSteps: 6,
    run: async ({ page, settled }) => {
      await typeIn(page.locator("#name"), "Sandpiper-Vt-5501");
      await page.keyboard.press("Enter");
      // A click 300 ms later, while the old view is still drawn: a locator click would wait for the transition.
      await Bun.sleep(300);
      await page.mouse.click(400, 300);
      await Bun.sleep(1500);
      await page.locator("#title").click({ timeout: 5000 });
      await page.keyboard.type("Turnstone-Title-5502", { delay: 15 });
      await page.keyboard.press("Enter");
      await settled();
      await typeIn(page.locator("#review"), "Knot-Review-5503");
      await page.locator("#check").click();
      await settled();
      await page.locator("#other").click();
    },
  },
];
