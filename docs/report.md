# The report, `steps.html`

The export's page for a person: the scenario read in a browser, with no Markdown reader and nothing to install, which the person can also reshape and save as a new file. Back to the [README](../README.md).

## What it shows

- The scenario's name, a summary when the person wrote one, when it was tested (**Testé le…**), its number of steps, what the mask hid, and two strips of one segment per step: the colour of its kind (each a link to its step), and its phase.
- An index of the steps on the left, kept in view while the page scrolls (hidden on a narrow window), with the parts' titles.
- The steps grouped by phase, **Étant donné** (where the test starts: the page opened, the sign-in), **Quand** (what the tester does) and **Alors** (what must show), and by the parts the person titled. While reading, a phase's band holds its word alone; while editing, what the phase holds too, and whether the page guessed it.
- Each step: its number and the time since the recording started, what the tester did (`Cliquer`, `Saisir`, `Choisir`, `Cocher`, `Décocher`, `Envoyer`, `Vérifier`, `Ouvrir la page`) and on what, with the value typed or chosen (in the index too), or the person's own title with the recorded one under it; a check the tester wrote an expected result for is titled by that sentence, in yellow, with the element checked under it; where it sits (dialog, form, group, list, table), the value typed or chosen, the expected result and what the page showed for a check, the person's comment, the page, the screenshot (a click shows it whole, another click closes it), and, folded under **Pour automatiser**, the element's facts, the XPath candidates with the number of elements each found, and the HTML around the element. A page opened by the click before it reads as one line, **→ arrive sur**, with a link to its screenshot.
- On each screenshot as taken, the yellow frame around the step's element and, on a large element, the ring where the click landed, drawn by the page over the image ([Screenshot and frame](steps-format.md#screenshot-and-frame)); under it, one line when the frame is dashed because another element covered the element, or when there is none because the element was no longer on screen. **Montrer l'élément de chaque étape sur les captures**, at the top, hides or shows every frame: the stylesheet reads the box. When the settings keep only the framed images, the page shows those, with no frame of its own and no switch.
- The data of `steps.json`, whole and unchanged, inside the page (`<script type="application/json" id="stepcapture-steps">`), and, once the person changed something, what they changed beside it (`#stepcapture-story`).

Its words are French, as the popup's, and its look is the extension's ([The theme](theme.md)). It follows the browser's light or dark setting, and prints the steps alone, one column, a step and its screenshot on one page when they fit, and a part's title or a phase's band on the page of the step it opens; a printed report has no **Pour automatiser** part and no controls.

## Editing it

The bar at the top: **Lire** and **Modifier**, **Annuler** and **Rétablir**, **Découper par page**, **Exporter**, **Enregistrer** and **Enregistrer sous…**. In **Modifier**:

- the scenario's name and a summary;
- each step's title, a comment, and its phase: the page guesses it (an expected result is **Alors**; the page opened first is **Étant donné**, and so is the whole first page when a password is typed there and the scenario goes on elsewhere; the rest is **Quand**), shown dashed until the person chooses one;
- the order: ↑ and ↓ on a step or a part, Alt+↑ and Alt+↓ from inside it, a step dragged by its handle **⋮⋮**, or a line dragged in the index; a step moved by ↑, ↓ or Alt stays where it was on the screen;
- a step taken out with **Retirer**, which gives the focus to the number of the step that takes its place: it waits under **Retirées** in the index, where **↺** puts it back after the step recorded last before it, with its title, comment, phase and marks;
- a part's title between two steps (**＋ titre de partie ici**), or one per page visited (**Découper par page**), which replaces the titles there were and says so: **Annuler** gives them back;
- Ctrl+Z and Ctrl+Maj+Z (or Ctrl+Y) undo and redo outside a field; inside one they are the field's own. What is typed in a field counts at once, so that **Enregistrer** and the page's closing find it, and **Annuler** takes back the letters typed in one field in a row as one change. A title takes 300 characters at most, a comment or the summary 10,000: the field takes no more.

### Drawing on a screenshot

Under each screenshot, in **Modifier**, four tools draw on it: **↗ Flèche** and **▭ Cadre** are dragged on the image, **T Texte** is a click where the text goes, whose field then takes what is typed, and **▮ Masquer** is dragged over an area to hide. The tool picked stays picked for the next drags, until another is picked, the same one again, Échap, or **Lire**; a drag of a few pixels draws nothing, and an area dragged past the image stops at its edge.

The marks are a red pen (`PAGE.annotation`) edged with white, apart from the yellow frame that says where the step acted, and are placed in the image's own pixels, so that they follow it at any size. A text wraps at half the image's width, and its tag stays inside the image. While editing, each mark carries a number, the same as its line in the list under the screenshot; the pointer or the focus on one lights the other. A mark dragged with no tool picked moves. Each line has **✕**, which takes the mark away, and a text has its field: both are reached with the keyboard, though drawing and moving need a mouse, a pen or a finger. Each mark, each move, is one change, which **Annuler** takes back, and the letters typed in a text are one more. A step keeps 100 marks at most, and the page says so when one more is drawn; a text keeps 200 characters.

**Masquer** hides an area of the image, not of the step: every step that shows the same screenshot, as steps in a row often do, shows it hidden and lists it with its **✕**, and it stays hidden when the step it was drawn on is set aside. With the tool picked, the page says in words that a hidden area is for good once the file is saved; once drawn, it says on how many steps the area is hidden, and the line under each of them says it too: a screenshot of the same page in another state is another image, which keeps its pixels. The area is drawn over the image at once, then the image is painted over in the page, in the theme's graphite; **Exporter → PDF** prints once the images are painted, and **Enregistrer** writes them so, a step set aside included: neither the file saved nor the PDF holds the pixels hidden, and the file saved cannot show them again. Until then, **✕** or **Annuler** shows the image as it was opened. It is offered only for a screenshot inside the page, and the page says why under one that is a file beside it (past 64 MiB), which is left as it is. A report holds 100 areas hidden at most until it is saved. The image painted is encoded again by the browser's canvas, about a third heavier than the capture on a real page; the others are saved byte for byte.

The marks are the report's: they show on the page and in its PDF, with no number, and the edited `steps.json` and `steps.md` list the arrows, frames and texts of each step, in its screenshot's pixels. The zip's own images are not changed: an area hidden in the report still shows in `step-NN.png`, which an edited `steps.md` names.

On a narrow screen the bar is tighter: **Annuler** and **Rétablir** show their sign alone, **Découper par page** reads **Découper**.

**Enregistrer** (Ctrl+S) writes the whole page again, with what the person changed, its screenshots, its stylesheets and its script, as a new file that opens, reads and edits again the same way, without the extension. The first time Chrome asks where (its **Save as** window), and the next ones write that same file while the page stays open; **Enregistrer sous…** (Ctrl+Maj+S) asks again. Where the browser has no such window, the file is downloaded, named after the scenario. A report whose screenshots are files beside it (past 64 MiB) saves without them: the saved file is kept in that folder. The page asks before it is closed with changes not saved.

**Exporter** gives, from the page:

- **Markdown**: `steps.md` in the person's order, with the parts (`## Part:`), each step under the person's title when there is one, a check under the result the tester expected, its phase and comment, and the steps set aside named at the end; the images it names are the export's files, beside it once it is put in the folder the zip was extracted to;
- **JSON**: `steps.json` as the person shaped it, still one that `bun run replay` reads ([The edited `steps.json`](steps-format.md#the-edited-stepsjson));
- **PDF**: the browser's print window, where **Save as PDF** writes the page as it reads, in **Modifier** too: the page prints as read, with no field and no control.

The zip's own `steps.md` and `steps.json` stay the recording as it was; the edited ones come from the report, when the person asks for them. Nothing is changed in the recording: the page keeps it whole and shows it through what the person changed, so an edit is always undone back to it.

## What it loads

Nothing from the network. The page carries its stylesheet, its fonts (IBM Plex, as data URLs, about 112 KB) and its script (about 80 KB of readable JavaScript); its own `Content-Security-Policy` forbids every load (`default-src 'none'`) but its stylesheet, its fonts (`font-src data:`) and its images, and runs only its own script, named by its SHA-256 (`script-src 'sha256-…'`): a script added to the page by hand does not run, and the page's script cannot make a request, which `default-src 'none'` refuses. Saving and exporting write a local file (a `Blob`), never a request. Without its script (a browser with JavaScript off, or one that refuses the page's policy), the page reads as it was saved, with no bar and no controls.

Its screenshots are inside it, as data URLs, while they weigh at most 64 MiB together (`EMBEDDED_SHOTS_MAX`), so that it opens whole from inside the zip, or sent alone. Past that, it shows the image files beside it (`img-src 'self'`, which on a page opened from the disk reaches the disk only) and says to open it from the extracted folder: the screenshots inside it would more than double the zip, and a downloaded zip is capped at about 380 MB ([The export](recording.md#the-export)). Two steps with the same screenshot carry it twice.

It shows nothing that `steps.json` does not hold, and what the person wrote: it is written from the same recording, after masking, and its images are the zip's, byte for byte: the screenshots as taken, or the framed ones when they are the only ones. A text that comes from the recorded page, or that the person typed, is written as text, never as markup.

## How to change it

The report lives in `src/html-report/`. A change there changes `dist/`, and so the release notes (`release.md`). One set of templates writes the page, in the service worker at the export and in the page itself when it is saved.

| File | What it holds |
|---|---|
| `report.css`, `editor.css` | the look: layout, type sizes, print, and the bar, the phases and the controls of editing; their colours and fonts are the theme's variables (`src/theme/palette.ts`, [The theme](theme.md)), one colour per kind of step (`--kind`) and per phase (`--phase`) |
| `labels.ts` | every word of the page |
| `render.ts` | the export's entry, `sessionHtml`: the page with the theme, the fonts and the script the build puts in |
| `page.ts` | the whole page from its parts, and its policy |
| `cover.ts`, `index-nav.ts`, `pieces.ts`, `toolbar.ts` | the head, the index, the list of steps with its parts and phases, the bar |
| `step.ts`, `shot.ts` | one step's section; its screenshot, with the frame drawn over it |
| `context.ts`, `automation.ts` | where an element sits, in words; the folded part of a step |
| `story.ts`, `phases.ts` | what the person changes, kept apart from the recording, and each change as a function that gives a new one; the guessed phases |
| `marks.ts`, `hidden.ts` | the marks on a screenshot and the areas hidden on an image, read back and changed |
| `mark-shapes.ts`, `mark-view.ts` | how a mark is drawn; the layer over a screenshot, and the tools and the list under it |
| `edited.ts`, `exports.ts` | the edited `steps.md` and `steps.json`; the list **Exporter** offers |
| `page-script.js` | the build's step that bundles `editor/` into the page and hashes it |
| `editor/` | the page's script: reading the page (`page-data.ts`), the controls (`actions.ts`, `drag.ts`), undo and redo (`history.ts`), drawing again (`view.ts`, `dom.ts`), drawing on a screenshot (`draw.ts`), moving a mark and lighting its line (`move-marks.ts`), saving and exporting (`files.ts`, `save.ts`), the images painted over where an area is hidden, shown, printed and saved (`burn.ts`) |
| `html.ts` | the engine: `html` templates that escape what they are given |

- **A field.** Read it from the step in `step.ts` (or `automation.ts`), write it with `html` and its words in `labels.ts`. A value given to `html` is escaped: never build markup by joining strings, and never give `trusted` a text from the recording or the person.
- **A section of the page.** A function returning `Html` beside the others, called from `pageHtml` in `page.ts`; the page's script draws it again only if it changes with the person's edits (`editor/view.ts`).
- **A change the person makes.** A function in `story.ts` that gives a new story, a control in the templates with its `data-action`, and its case in `editor/actions.ts`; **Annuler** comes with it.
- **An export.** An entry in `EXPORTERS` (`exports.ts`): its words and how it is made from the story. The menu and the script read that list.
- **A kind of step or of context.** `labels.ts` stops compiling until it has its words; `src/theme/palette.ts` holds the kind's colour, which `report.css` and the popup's `popup.css` give it (`[data-kind="…"]`).

The repository's formatter formats the templates tagged `html` as HTML: the spaces it moves between tags do not change what the page shows. `src/html-report/render.test.ts` checks the page's policy, its escaping and its sections; `story.test.ts`, `phases.test.ts`, `marks.test.ts`, `hidden.test.ts`, `mark-view.test.ts`, `edited.test.ts` and `editor/history.test.ts` the changes, the phases, the marks, the edited exports and undo; `e2e/report-editor.e2e.ts` edits a report in Chromium, saves it, opens the saved file and edits it again, reads it with no script, and exports it; `e2e/report-marks.e2e.ts` draws on its screenshots with the mouse, moves a mark and saves; `e2e/report-hiding.e2e.ts` hides areas on a narrow screen, sets aside the steps they were drawn on, prints and saves, and reads every pixel of each area and around it; `e2e/report-print.e2e.ts` prints a report with a part's title before each step and reads on which page each heading and each screenshot lands; `e2e/extension.e2e.ts` opens a real export's report from the disk and checks that it shows every step and image, runs its script and makes no request; `e2e/export.e2e.ts` does so for a recording past the 64 MiB; `e2e/highlight.e2e.ts` reads the frames it draws.
