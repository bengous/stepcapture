// Frames drawn at another size than their document, and views a transition keeps on screen over the next document:
// what this scenario is for is the screenshots, which `compare` reads for covers. The frames: CSS `zoom` on the frame,
// on an ancestor, a transform that enlarges it, and a frame of another origin zoomed or scaled down (#62); then frames
// a transform mirrors or turns half a turn without changing their drawn size (#95). The transitions: a fade in the same document, and one from a form to the next document (#60).
import { type Scenario, typeIn } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

const FIELD = `<!doctype html><html lang="fr"><head><meta charset="utf-8">${STYLE}</head><body style="margin:4px">
<div style="height:50px">Cadre</div><label>Code <input id="field" style="width:200px"></label></body></html>`;

const FRAME = "width:300px;height:100px;border:1px solid #888;display:block;margin:4px 0";

const DRAWN: TrapPage = ({
  other,
}) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Cadres dessinés</title>${STYLE}</head><body>
<h1>Cadres dessinés</h1>
<iframe id="zoomed" title="Zoom" src="/drawn-field" style="${FRAME};zoom:1.5"></iframe>
<div style="zoom:1.5"><iframe id="around" title="Zoom autour" src="/drawn-field" style="${FRAME}"></iframe></div>
<iframe id="grown" title="Agrandi" src="/drawn-field" style="${FRAME};transform:scale(1.5);transform-origin:0 0;margin-bottom:54px"></iframe>
<iframe id="other-zoomed" title="Zoom autre origine" src="${other}/drawn-field" style="${FRAME};zoom:1.5"></iframe>
<iframe id="other-scaled" title="Réduit autre origine" src="${other}/drawn-field" style="${FRAME};transform:scale(0.7);transform-origin:0 0"></iframe>
<button id="after">Après</button>
</body></html>`;

const TURNED: TrapPage = ({
  other,
}) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Cadres retournés</title>${STYLE}</head><body>
<h1>Cadres retournés</h1>
<iframe id="mirrored" title="Miroir" src="/drawn-field" style="${FRAME};transform:scaleX(-1)"></iframe>
<div style="rotate:180deg;width:310px"><iframe id="turned" title="Demi-tour" src="/drawn-field" style="${FRAME}"></iframe></div>
<iframe id="other-turned" title="Demi-tour autre origine" src="${other}/drawn-field" style="${FRAME};border:0;transform:rotate(180deg)"></iframe>
<div id="flipped" style="transform:scaleY(-1);width:310px"></div>
<button id="after">Après</button>
<script>
document.querySelector('#flipped').attachShadow({ mode: 'open' }).innerHTML = '<iframe id="shadowed" title="Dans une ombre" src="/drawn-field" style="${FRAME}"></iframe>';
</script>
</body></html>`;

const FADE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Fondu</title>${STYLE}
<style>::view-transition-old(root),::view-transition-new(root){animation-duration:1500ms}</style></head><body>
<h1>Fondu</h1>
<div id="app"><label for="name">Nom</label> <input id="name" style="width:260px"></div>
<form action="/drawn-next" method="get"><label for="city">Ville</label> <input id="city" style="width:260px"> <button id="send">Envoyer</button></form>
<script>
document.querySelector('#name').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const next = () => { document.querySelector('#app').innerHTML = '<div style="background:#2f9e44;color:#fff;width:600px;height:120px">Suite</div>'; };
  document.startViewTransition ? document.startViewTransition(next) : next();
});
</script></body></html>`;

const NEXT = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Suite</title>${STYLE}
<style>@view-transition{navigation:auto}::view-transition-old(root){animation:vt-old 1500ms step-end both}
::view-transition-new(root){animation:vt-new 1500ms step-end both}
@keyframes vt-old{from{opacity:1}to{opacity:0}}@keyframes vt-new{from{opacity:0}to{opacity:1}}</style></head><body>
<h1>Suite</h1><div style="background:#2f9e44;width:600px;height:300px"></div><button id="end">Fin</button></body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [
  ["/drawn", DRAWN],
  ["/drawn-turned", TURNED],
  ["/drawn-field", FIELD],
  // The form's page opts in to a transition across documents too.
  ["/drawn-fade", FADE.replace("<style>", "<style>@view-transition{navigation:auto}")],
  ["/drawn-next", NEXT],
];

export const scenarios: readonly Scenario[] = [
  {
    id: "drawn",
    where: "trap",
    start: "/drawn",
    catches:
      "A frame enlarged by CSS zoom (on it or an ancestor) or a transform, and a frame of another origin zoomed or " +
      "scaled down: on main before #62's fix each was covered at its document's size, the value beside it readable " +
      "in the screenshot.",
    alsoIn: "e2e/shot-mask.e2e.ts (frames drawn at another size)",
    secrets: [
      "Avocet-Zoom-6101",
      "Dunlin-Around-6102",
      "Plover-Grown-6103",
      "Curlew-Other-6104",
      "Godwit-Scaled-6105",
    ],
    visible: ["Après"],
    minSteps: 6,
    run: async ({ page, settled, act }) => {
      // Playwright's clicks miss in a frame enlarged by `zoom`: the field is focused, then typed in.
      for (const [frame, value] of [
        ["#zoomed", "Avocet-Zoom-6101"],
        ["#around", "Dunlin-Around-6102"],
        ["#grown", "Plover-Grown-6103"],
        ["#other-zoomed", "Curlew-Other-6104"],
        ["#other-scaled", "Godwit-Scaled-6105"],
      ] as const) {
        await page.frameLocator(frame).locator("#field").focus();
        await page.keyboard.type(value, { delay: 15 });
      }
      await settled();
      await act("after", page.locator("#after"));
    },
  },
  {
    id: "drawn-turned",
    where: "trap",
    start: "/drawn-turned",
    catches:
      "A frame mirrored by a transform, one turned half a turn by `rotate` on an element around it, one of another " +
      "origin turned with no border (its drawn box has its viewport's size), and one in a shadow root of an element " +
      "flipped upside down: on main before #95's fix each was covered at its unturned places, the value readable.",
    alsoIn: "e2e/shot-mask.e2e.ts (frames turned or mirrored)",
    secrets: [
      "Turnstone-Mirror-6301",
      "Sanderling-Turned-6302",
      "Knot-Other-6303",
      "Stint-Shadow-6304",
    ],
    visible: ["Après"],
    minSteps: 5,
    run: async ({ page, settled, act }) => {
      for (const [frame, value] of [
        ["#mirrored", "Turnstone-Mirror-6301"],
        ["#turned", "Sanderling-Turned-6302"],
        ["#other-turned", "Knot-Other-6303"],
        ["#flipped iframe", "Stint-Shadow-6304"],
      ] as const) {
        await page.frameLocator(frame).locator("#field").focus();
        await page.keyboard.type(value, { delay: 15 });
      }
      await settled();
      await act("after", page.locator("#after"));
    },
  },
  {
    id: "drawn-transitions",
    where: "trap",
    start: "/drawn-fade",
    catches:
      "A click made while a view transition fades the old view out, then a form sent into a transition across " +
      "documents that holds its old view: on main before #60's fix both screenshots showed the value typed.",
    alsoIn: "e2e/shot-route.e2e.ts (in a view transition, next document in a view transition)",
    secrets: ["Redshank-Fade-6201", "Greenshank-Sent-6202"],
    minSteps: 6,
    run: async ({ page, settled }) => {
      await typeIn(page.locator("#name"), "Redshank-Fade-6201");
      await page.keyboard.press("Enter");
      // A click 300 ms later, while the old view still fades out: a locator click would wait for the transition.
      await Bun.sleep(300);
      await page.mouse.click(700, 400);
      await settled();
      await typeIn(page.locator("#city"), "Greenshank-Sent-6202");
      await page.locator("#send").click();
      await settled();
      await page.locator("#end").click();
    },
  },
];
