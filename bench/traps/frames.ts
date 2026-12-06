// Values typed in frames: nested frames of the page's origin, a frame of another origin, a frame with no address,
// and the top page repeating what a frame holds.
import { type Scenario, typeIn } from "../scenario.ts";
import { STYLE, type TrapPage } from "./style.ts";

const FRAME_STYLE = "width:560px;border:1px solid #888;display:block;margin:4px 0";

const TOP: TrapPage = ({
  other,
}) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Cadres</title>${STYLE}</head><body>
<h1>Cadres</h1>
<iframe id="outer" title="Imbriqué" src="/frames-a" style="${FRAME_STYLE};height:190px"></iframe>
<iframe id="same" title="Même origine" src="/frames-field" style="${FRAME_STYLE};height:60px"></iframe>
<iframe id="cross" title="Autre origine" src="${other}/frames-field" style="${FRAME_STYLE};height:60px"></iframe>
<iframe id="blank" title="Sans adresse" style="${FRAME_STYLE};height:60px"></iframe>
<p>Écho du cadre : <span id="echo-same"></span></p>
<p>Écho du cadre sans adresse : <span id="echo-blank"></span></p>
<button id="after">Après</button>
<script>
const blank = document.querySelector('#blank').contentDocument;
blank.body.innerHTML = '<label>Code <input id="field" style="width:300px"></label>';
setInterval(() => {
  try { document.querySelector('#echo-same').textContent = document.querySelector('#same').contentDocument.querySelector('#field').value; } catch {}
  try { document.querySelector('#echo-blank').textContent = blank.querySelector('#field').value; } catch {}
}, 150);
</script></body></html>`;

const A = `<!doctype html><html lang="fr"><head><meta charset="utf-8">${STYLE}</head><body style="margin:4px">
<p>Cadre A</p><iframe title="Cadre B" src="/frames-b" style="width:500px;height:110px;border:1px solid #888"></iframe></body></html>`;

const B = `<!doctype html><html lang="fr"><head><meta charset="utf-8">${STYLE}</head><body style="margin:4px">
<label for="tag">Étiquette</label><div><span id="chips"></span><input id="tag" style="width:160px"></div>
<script>
document.querySelector('#tag').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const chip = document.createElement('span'); chip.className = 'chip'; chip.textContent = event.target.value;
  document.querySelector('#chips').append(chip); event.target.value = '';
});
</script></body></html>`;

const FIELD = `<!doctype html><html lang="fr"><head><meta charset="utf-8">${STYLE}</head><body style="margin:4px">
<label>Code <input id="field" style="width:300px"></label></body></html>`;

export const pages: readonly (readonly [string, TrapPage])[] = [
  ["/frames", TOP],
  ["/frames-a", A],
  ["/frames-b", B],
  ["/frames-field", FIELD],
];

export const scenarios: readonly Scenario[] = [
  {
    id: "frames",
    where: "trap",
    start: "/frames",
    catches:
      "A chip typed in a frame nested in a frame of the page's origin (#38, #55), a field of a same-origin frame the " +
      "top page repeats, a field in a frame of another origin, and one in a frame with no address that the page " +
      "repeats (#42, PR #57).",
    alsoIn: "e2e/shot-mask.e2e.ts (a frame of each origin, a scaled frame), e2e/extension.e2e.ts",
    secrets: ["Bittern-Chip-3301", "Gadwall-Cross-3304"],
    known: [
      {
        secret: "Shrike-Frame-3302",
        why: "the top page's text repeating a frame's value is not masked (README, Data: 'in another frame'); PR #57 masks it",
      },
      {
        secret: "Wigeon-Blank-3303",
        why: "a frame with no address gets no recorder until PR #57 (match_origin_as_fallback) is merged",
      },
    ],
    visible: ["Après"],
    minSteps: 5,
    run: async ({ page, settled, act }) => {
      const nested = page.frameLocator("#outer").frameLocator("iframe");
      await typeIn(nested.locator("#tag"), "Bittern-Chip-3301");
      await page.keyboard.press("Enter");
      await typeIn(page.frameLocator("#same").locator("#field"), "Shrike-Frame-3302");
      await typeIn(page.frameLocator("#cross").locator("#field"), "Gadwall-Cross-3304");
      await typeIn(page.frameLocator("#blank").locator("#field"), "Wigeon-Blank-3303");
      await settled();
      await act("echo-same", page.locator("#echo-same"));
      await act("echo-blank", page.locator("#echo-blank"));
      await act("after", page.locator("#after"));
    },
  },
];
