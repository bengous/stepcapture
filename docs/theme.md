# The theme

One look for every screen Stepcapture draws: the side panel and the popup, the settings page, the report (`steps.html`), and what it shows in a recorded page. Back to the [README](../README.md).

## What it is

Graphite and highlighter yellow. The yellow marks only the main button and the expected result, as a tester highlights a line of a test sheet; the recording under way is a red light. Each kind of step has its colour, the same in the popup's list and in the report (its verb, its index, its strip). Light and dark follow the system's setting. Every colour used as text reads at 4.5:1 at least on its background, in both.

The type is IBM Plex Sans, with IBM Plex Mono for XPaths and HTML: the same on every computer. The extension ships the font files (Latin subset, four weights, 84 KB, under the SIL Open Font License, in `dist/fonts/` with their licences); the report carries them inside it (about 112 KB more per report). A character outside the subset, and any text before a font has loaded, takes the system's font.

In a recorded page: the widget, when the settings choose it, and the card that asks an expected result are graphite in the dark scheme whatever the page, with the system's font (a page's policy may refuse the extension's fonts); a yellow wash with a darker yellow border follows the pointer while pointing at an element, the notice is graphite, and an element card's image outlines its element in yellow with a thin graphite line around it, and so does the frame around each step's element on its framed screenshot and in the report (`PAGE.highlight`, `PAGE.highlightEdge`), whatever the kind of step. What the person draws on a screenshot in the report, an arrow, a frame or a text, is a red pen edged with white, a text written white on it (`PAGE.annotation`, `PAGE.annotationEdge`, `PAGE.annotationText`), and an area hidden is painted graphite (`PAGE.hiddenArea`). The toolbar badge is yellow. The grey covers drawn over masked values keep their own grey ([Masking](masking.md#in-the-screenshots)).

## Change a colour or the font

Every value is in `src/theme/palette.ts`, and nowhere else:

| Name | What it colours |
|---|---|
| `LIGHT`, `DARK` | each token, in light and in dark: backgrounds (`paper`, `surface`, `soft`), `line`, text (`ink`, `muted`), the accent (`accent`, `accentInk`, `accentText`, `accentSoft`), states (`recording`, `ok`, `warn`, `bad`), one colour per kind of step, and `expectFill` behind an expected result |
| `SANS`, `MONO`, `FONT_FILES` | the fonts, and the files of `src/theme/fonts/` that hold them |
| `PAGE` | what Stepcapture draws in a recorded page, on a card's image and around a step's element on its screenshot, the toolbar badge |

The build writes the tokens as CSS variables (`--paper`, `--accent-ink`…) in `dist/theme.css`, which the popup and the settings page load first; the report writes the same sheet into its page. The stylesheets (`src/pages/*.css`, `src/html-report/report.css`) use the variables and hold no colour of their own: `src/theme/palette.test.ts` refuses a colour written anywhere else under `src/`, and a text colour that reads under 4.5:1. Change a value, then `bun run check:fast` and `bun run build`.

To change the font, put its `.woff2` files in `src/theme/fonts/` with its licence, name them in `FONT_FILES` and the family in `SANS` or `MONO`.
