---
paths:
  - "src/theme/**"
  - "src/pages/*.css"
  - "src/html-report/report.css"
  - "src/recorder/pointing.ts"
  - "src/recorder/notice.ts"
  - "src/recorder/in-page.ts"
  - "src/recorder/expect-card.ts"
  - "src/widget/style.ts"
---

# The theme

`docs/theme.md` says what the theme is and how to change it; these are the constraints it rests on.

- `src/theme/palette.ts` is the one place a colour or a font is written. `sheet.ts` turns it into CSS variables (`themeSheet`): the build writes them as `dist/theme.css`, which every extension page links before its own sheet, and the report writes them into its page. `palette.test.ts` refuses a hex colour anywhere else under `src/` (the grey covers of `src/screenshots/canvas.ts` aside, which belong to the mask) and a text colour under 4.5:1 on `paper`, `surface` or `soft`, light and dark.
- The widget's stylesheet (`src/widget/style.ts`) takes the dark scheme's colours from `palette.ts` and the system's sans font: a page's policy may refuse the extension's fonts, and the page's CSS and the theme's variables do not reach its shadow root.
- What the recorder draws in a page (`PAGE`) is inline style, set from the content script: the page's own CSS does not reach it, nor do the theme's variables or fonts. Its colours must differ from the colours pages commonly use: the end-to-end checks find the pointing highlight by its border colour and count the notice's and the outline's pixels in screenshots (`tests.md`).
- The extension pages' policy (`content_security_policy` in `src/manifest.ts`) allows fonts from the extension only (`font-src 'self'`); the report's, the data URLs it carries (`font-src data:`). The service worker cannot read the extension's files without a request, which `FORBIDDEN` refuses in its code: the report's fonts reach it as data URLs that `font-data.js`, a Bun macro imported `with { type: "macro" }`, writes into the bundle and into the unit tests' modules. The macro is JavaScript with a `.d.ts` beside it: the runtime's type check has no Node or Bun types.
- `fonts/` holds `.woff2` files with their licences, copied as is to `dist/fonts/`: the only files of `dist/` that are not text.
