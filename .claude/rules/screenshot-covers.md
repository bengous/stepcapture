---
paths:
  - "src/screenshots/fields.ts"
  - "src/screenshots/fields-report.ts"
  - "src/screenshots/scrolled.ts"
  - "src/recorder/typed.ts"
  - "src/screenshots/visible.ts"
  - "src/screenshots/repeats.ts"
  - "src/screenshots/measure.ts"
  - "src/screenshots/covers.ts"
  - "src/screenshots/shots.ts"
  - "src/screenshots/canvas.ts"
  - "src/screenshots/frame-memory.ts"
  - "e2e/shot-mask.e2e.ts"
  - "e2e/shot-widgets.e2e.ts"
  - "e2e/shot-route.e2e.ts"
---

# Covering masked values in screenshots

What is covered, and what stays visible, is the README's Data and Limits: change them with the code.

- A cover may be too large, never too small. A box cuts a cover only where it surely clips: an ancestor a positioned element escapes, an inline box, `display: contents`, the root and the body (whose overflow is the viewport's) do not (`src/screenshots/visible.ts`). A field under a dialog is covered on top of the dialog: a dimmed backdrop lets it show through, and no measure tells an opaque cover from a translucent one.
- The capture is never delayed for the covers: the frames are measured as `captureVisibleTab` starts and again once it returns, and both are drawn, with the top frame's fields sent with a typed field's step (the page may change right after).
- `captureVisibleTab` copies the last frame drawn, which can predate a scroll the layout already holds: on mui.com, a click Playwright scrolled to moved the page 473 px, and the measure saw the new position while the image showed the old one. `src/screenshots/scrolled.ts` keeps the recent scroll positions of the document and of each box that scrolled (a box whose first scroll event has not come yet is taken from its start); the report measures again with `atPastScroll` (`src/screenshots/visible.ts`) for one box, and covers the boxes whole past that. A same-origin frame's own scrolling boxes are its own recorder's: the parent does not follow them.
- A custom select or tags input often leaves its combobox field empty and draws the choice in a sibling (react-select, MUI Autocomplete): such a field is covered with its widget, the ancestors up to the first framed one, stopped by another field, a label or a heading, or past 160 px or three times the field's height. What `endsWidget` lets through was each a leak: MUI's hidden legend, Tom Select's `javascript:` ×, Angular Material's own label. Widening per library keeps missing some: the net is the remembered values of `src/mask/mask.ts` (PR #31), searched in the page's text (`soughtOf` in `src/screenshots/repeats.ts`).
- A value drives the text net only where the tester could read it: a field that draws its text (`drawsText` in `src/screenshots/fields.ts`: MUI's code editors keep their code in a text area with transparent glyphs, whose lines covered each word of the prose), a password field wherever it is. A value the tester typed, then hid or saw taken by the page, comes from the remembered values instead: `src/recorder/typed.ts` keeps the last typed value, taken when the field no longer shows it, letters and digits compared in one case (a page that upper-cases each key must not leave every prefix remembered), at the next `beforeinput` (Chromium sends one for Enter after the page's `keydown`), at `focusout` (a click on another field or Tab makes no step), or at the step, when the page prevented the key (Angular Material's chip input). The scrolling element is the document's: taking it for a box covered every field again where it stood before the page scrolled.
- `chrome.tabs.sendMessage` without `frameId` reaches every frame but returns the first answer only: the top frame answers, and a frame of another origin sends its report as a request of its own (`fields`).
- Nothing maps a frame element to its `frameId` within the permissions: `chrome.runtime.getFrameId` is absent from content scripts and extension pages in Chromium 158 (measured), and `webNavigation.getAllFrames` would be a new permission. A frame of another origin is placed by matching its viewport size to its parent's frame boxes (`src/screenshots/covers.ts`); when that fails, the frame boxes are covered whole.
- The elements of a frame of the same origin, read from its parent, belong to another realm: `instanceof` fails on them; tell elements apart by `localName`.
- A recorder reads what the recorders of the frames of its origin, around and within it, remember through their windows, in the extension's isolated world (`rememberedAround` in `src/screenshots/frame-memory.ts`), for the screenshots as for the text export: measured in Chromium, the page's own `contentWindow` shows nothing of it. A `CustomEvent` or a `postMessage` would hand the values to the page. A frame whose fields cannot be placed (a transform, too deep) is covered whole when its text shows a value sought, not only a field (`wholes` in `src/screenshots/fields.ts`).
- The fields a typed field's step sends stay covered on its screenshot, even where the image shows the next view (#36): never remove one. The DOM no longer holding the field does not prove that the screen no longer shows it. PR #55 tried: drop the cover once the field's node had left, a frame was painted without it 300 ms before a later capture, that capture covered nothing there and drew the same pixels. A view transition broke it (cold check of #55): the screen keeps the old view as a frozen snapshot while the document is already the new one, so the later capture had the field's very pixels and measures of a document without it, and the value came out. A check of what the image shows reads beside the field, not under it: the cover hides the colour under it.
- The recorder holds no zod: a report is parsed by the service worker (`FieldsReportSchema`).
