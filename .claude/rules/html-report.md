---
paths:
  - "src/html-report/**"
  - "src/export/export.ts"
---

# The report, `steps.html`

`docs/report.md` says what the page shows and how to change it; these are the constraints it rests on.

- The page is written from the recording as `steps.json` exports it, after masking, and nothing else: a field it shows that `steps.json` lacks would leave the mask's checks, which read the text export and the images. Its images are the zip's own data URLs; `exportMismatch` in `e2e/kit.ts` checks both against the zip.
- Every value from the recording goes through `html`, which escapes it, and only into text or a double-quoted attribute: a page's text can be `</script>` or an attribute's end. `trusted` takes the report's own markup only; `imageDataUrl` checks a data URL rather than escaping its megabytes; `scriptJson` writes `<` as `<` inside the data block.
- Its `Content-Security-Policy` (`policy` in `page.ts`) is the promise that it loads nothing: no remote image, no font but the data URLs it carries (`font-src data:`), and no script but its own, named by its SHA-256 in `script-src`; `default-src 'none'` stays, which refuses any request the script would make. The script element's text is the hashed code byte for byte: `scriptElement` writes it outside a template, which the formatter would indent.
- The page's script is `editor/`, bundled by the Bun macro `page-script.js` (`bun build` run as a command: a macro that calls `Bun.build` waits on itself). It writes `</script` as `<\/script` and refuses `<!--` and zod, which would evaluate strings the policy refuses: the page reads `steps.json` with no schema, and draws what it reads only through the templates.
- One set of templates writes the page, in the service worker (`render.ts`) and in the page when it saves itself (`editor/files.ts`): everything comes to `pageHtml` as an argument, the stylesheets and the script too, so the script carries no second copy of the fonts. A part of the page added to the templates is drawn by both; one the person's edits change is drawn again by `editor/view.ts`.
- The recording in `#stepcapture-steps` is never changed: what the person changes is the story (`story.ts`), written beside it in `#stepcapture-story` once it differs from the recording's. Each change gives a new story and leaves the one it was given as it was, which undo rests on. `readStory` takes what it can of a story read back from a page edited by hand, and shows a step it lost rather than drop it.
- The page as written holds every control of editing, hidden by `editor.css` unless the body has `editing`, and its bar is `hidden` until the script runs: without the script, the page reads and shows no control. A step set aside stays in the page, hidden, so that its screenshot is saved with it.
- A step's anchor (`#step-N`, `#shot-N`) is its number in the recording, which never changes; the number it shows is its place among the steps shown.
- Its colours and fonts are the theme's (`theme.md`): `render.ts` writes `themeSheet` before `report.css`, with the fonts as data URLs that `fontDataUrls`, a Bun macro, puts in the code at build time. `report.css` uses the theme's variables and writes no colour of its own.
- `Html` is a list of chunks, never one string until it is encoded: the screenshots inside it can exceed V8's maximum string length. `encodeHtml` joins the small chunks and keeps each data URL its own.
- The stylesheets are `.css` files imported `with { type: "text" }`, which Bun's bundler and test runner inline; `report.d.css.ts` and `editor.d.css.ts` give their type (`allowArbitraryExtensions`).
- oxfmt formats a template tagged `html` as HTML (spaces between tags, `/>`): a test compares markup with that layout flattened (`flat` in `render.test.ts`). The script's text holds the templates' markup: a check of what the page shows reads it without `#stepcapture-editor` (`withoutScript` there, `html` of `readExport` in `e2e/kit.ts`).
- The frame over a screenshot (`overlay` in `step.ts`) is placed in percent of the image, from the step's `highlight` in CSS pixels of its `viewport`, so that it follows the image at any size, enlarged too. The switch that hides the frames is a checkbox the stylesheet reads (`body:has(#frames:not(:checked))`), which works with no script. The frame is drawn by the page only over a screenshot as taken; when the export keeps only the framed images, the page shows those and draws nothing.
