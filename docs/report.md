# The report, `steps.html`

The export's page for a person: the scenario read in a browser, with no Markdown reader and nothing to install. Back to the [README](../README.md).

## What it shows

- The scenario's name, when it was recorded, its number of steps, what the mask hid, and a strip of one segment per step, in the colour of its kind, each a link to its step.
- An index of the steps on the left, kept in view while the page scrolls (hidden on a narrow window).
- Each step: its number and the time since the recording started, what the tester did (`Cliquer`, `Saisir`, `Choisir`, `Cocher`, `Décocher`, `Envoyer`, `Vérifier`, `Ouvrir la page`) and on what, where it sits (dialog, form, group, list, table), the value typed or chosen, the expected result and what the page showed for a check, the page, the screenshot (a click shows it whole, another click closes it), and, folded under **Pour automatiser**, the element's facts, the XPath candidates with the number of elements each found, and the HTML around the element.
- On each screenshot as taken, the yellow frame around the step's element and, on a large element, the ring where the click landed, drawn by the page over the image ([Screenshot and frame](steps-format.md#screenshot-and-frame)); under it, one line when the frame is dashed because another element covered the element, or when there is none because the element was no longer on screen. **Montrer l'élément de chaque étape sur les captures**, at the top, hides or shows every frame, with no script: the stylesheet reads the box. When the settings keep only the framed images, the page shows those, with no frame of its own and no switch.
- The data of `steps.json`, whole, inside the page (`<script type="application/json" id="stepcapture-steps">`), for what a later version of the page does with it.

Its words are French, as the popup's, and its look is the extension's ([The theme](theme.md)). It follows the browser's light or dark setting, and prints the steps alone, one column, a screenshot never split across two pages; a printed report has no **Pour automatiser** part.

## What it loads

Nothing from the network. The page carries its stylesheet and its fonts (IBM Plex, as data URLs, about 112 KB); its own `Content-Security-Policy` forbids every load (`default-src 'none'`) but its stylesheet, its fonts (`font-src data:`) and its images, and runs no script. Its screenshots are inside it, as data URLs, while they weigh at most 64 MiB together (`EMBEDDED_SHOTS_MAX`), so that it opens whole from inside the zip, or sent alone. Past that, it shows the image files beside it (`img-src 'self'`, which on a page opened from the disk reaches the disk only) and says to open it from the extracted folder: the screenshots inside it would more than double the zip, and a downloaded zip is capped at about 380 MB ([The export](recording.md#the-export)).

It shows nothing that `steps.json` does not hold: it is written from the same recording, after masking, and its images are the zip's, byte for byte: the screenshots as taken, or the framed ones when they are the only ones. A text that comes from the recorded page is written as text, never as markup.

## How to change it

The report lives in `src/html-report/`. A change there changes `dist/`, and so the release notes (`release.md`).

| File | What it holds |
|---|---|
| `report.css` | the look: layout, type sizes, print; its colours and fonts are the theme's variables (`src/theme/palette.ts`, [The theme](theme.md)), one colour per kind of step (`--kind`) |
| `labels.ts` | every word of the page |
| `render.ts` | the page: its head and policy, the header, the index, the footer; `sessionHtml` is the entry |
| `step.ts` | one step's section |
| `context.ts` | where an element sits, in words |
| `automation.ts` | the folded part of a step |
| `html.ts` | the engine: `html` templates that escape what they are given |

- **A field.** Read it from the step in `step.ts` (or `automation.ts`), write it with `html` and its words in `labels.ts`. A value given to `html` is escaped: never build markup by joining strings, and never give `trusted` a text from the recording.
- **A section of the page.** A function returning `Html` beside the others in `render.ts`, called from `sessionHtml`.
- **A kind of step or of context.** `labels.ts` stops compiling until it has its words; `src/theme/palette.ts` holds the kind's colour, which `report.css` and the popup's `popup.css` give it (`[data-kind="…"]`).
- **A button** (export to PDF, Markdown, JSON). The page runs no script today: one added goes in the page itself, its SHA-256 hash in the policy's `script-src`, and `default-src 'none'` stays, so that the script reaches no network either. The data it needs is in `#stepcapture-steps`; a PDF is the browser's print of the page.

The repository's formatter formats the templates tagged `html` as HTML: the spaces it moves between tags do not change what the page shows. `src/html-report/render.test.ts` checks the page's policy, its escaping and its sections; `e2e/extension.e2e.ts` opens a real export's report from the disk and checks that it shows every step and image and makes no request; `e2e/export.e2e.ts` does so for a recording past the 64 MiB; `e2e/highlight.e2e.ts` reads the frames it draws.
