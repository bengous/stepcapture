---
paths:
  - "src/html-report/**"
  - "src/export/export.ts"
---

# The report, `steps.html`

`docs/report.md` says what the page shows and how to change it; these are the constraints it rests on.

- The page is written from the recording as `steps.json` exports it, after masking, and nothing else: a field it shows that `steps.json` lacks would leave the mask's checks, which read the text export and the images. Its images are the zip's own data URLs; `exportMismatch` in `e2e/kit.ts` checks both against the zip.
- Every value from the recording goes through `html`, which escapes it, and only into text or a double-quoted attribute: a page's text can be `</script>` or an attribute's end. `trusted` takes the report's own markup only; `imageDataUrl` checks a data URL rather than escaping its megabytes; `scriptJson` writes `<` as `<` inside the data block.
- Its `Content-Security-Policy` (`policy` in `render.ts`) is the promise that it loads nothing: no script, no remote image, no font but the data URLs it carries (`font-src data:`). A script added later goes in the page with its hash in `script-src`; `default-src 'none'` stays.
- Its colours and fonts are the theme's (`theme.md`): `render.ts` writes `themeSheet` before `report.css`, with the fonts as data URLs that `fontDataUrls`, a Bun macro, puts in the code at build time. `report.css` uses the theme's variables and writes no colour of its own.
- `Html` is a list of chunks, never one string until it is encoded: the screenshots inside it can exceed V8's maximum string length. `encodeHtml` joins the small chunks and keeps each data URL its own.
- The stylesheet is a `.css` file imported `with { type: "text" }`, which Bun's bundler and test runner inline; `report.d.css.ts` gives its type (`allowArbitraryExtensions`).
- oxfmt formats a template tagged `html` as HTML (spaces between tags, `/>`): a test compares markup with that layout flattened (`flat` in `render.test.ts`).
- The frame over a screenshot (`overlay` in `step.ts`) is placed in percent of the image, from the step's `highlight` in CSS pixels of its `viewport`, so that it follows the image at any size, enlarged too. The switch that hides the frames is a checkbox the stylesheet reads (`body:has(#frames:not(:checked))`): the page has no script. The frame is drawn by the page only over a screenshot as taken; when the export keeps only the framed images, the page shows those and draws nothing.
