# Stepcapture

A Chrome and Edge extension that records a manual browser test as steps an agent can read. At each interaction it keeps what the tester did, the element it targeted (role, accessible name, label, heading above it, opening tag, state), XPath candidates counted against the live page, the DOM around the element, and a screenshot. The tester can point at an element and write the expected result in their own words. The export is a folder of files on disk; nothing leaves the machine.

![A tester fills a form, points at the confirmation message to write the expected result, then exports the steps](docs/demo.gif)

The demo is a run of `bun run verify:live` on the local demo application (`bun run demo-app`), cut and captioned; the script answers the page prompt where a tester would type the expected result.

The source is TypeScript in `src/`. `bun run build` writes the extension to `dist/`: a plain folder of readable JavaScript, HTML and CSS that a browser loads as is, on a workstation with nothing else installed.

## Load

- Without building: each [release](https://github.com/bengous/stepcapture/releases) carries `dist/` as a zip. Unzip it to a folder that stays in place, since the browser reads it at each launch.
- A new version: replace the folder's contents with the new `dist/` and relaunch the browser. The service worker's file name (`background-<hash>.js`) and the fourth part of the version (`0.4.2.<number>`, shown as `0.4.2`) follow the worker's code, since a browser keeps the worker it registered while both are unchanged. A settings tab left open across the update gets no answer from the extension until the browser is closed and reopened; the page and the popup then say so.
- Chrome or Edge: `chrome://extensions` or `edge://extensions`, developer mode, **Load unpacked**, the `dist/` folder. On a managed workstation the IT policy decides whether unpacked extensions may load (`ExtensionInstallAllowlist`, `ExtensionSettings`, `DeveloperToolsAvailability`).
- Brave on this machine: `bun run install:brave` after each push to `main` builds `origin/main` and copies its `dist/` to `~/.local/share/stepcapture`, which Brave loads at launch through `--load-extension` (dotfiles `dot_config/brave-flags.conf.tmpl`). The manifest's `key` keeps the extension ID `dfbdjffmipjbpnkljiabijmhmclgmdjn` wherever the directory lives.

The keys are suggested ones: `Alt+Shift+S` (open the popup), `Alt+Shift+E` (point at an expected result) and `Alt+Shift+F` (capture an element). The browser assigns each only if no other extension holds it when Stepcapture is installed, and leaves some keys unassigned anyway (Chromium refuses `Alt+Shift+C`); a key left unassigned stays so even once freed. The settings page lists the keys the browser really assigned, says when one is not, and opens `chrome://extensions/shortcuts` (`edge://`, `brave://`), where they are set.

## Settings

The gear in the popup, or **Options** on the extension's page in the browser, opens the settings page. Each setting is saved on its own as soon as it changes, the folder as it is typed once it is valid, in the browser's local storage beside the recording; **Effacer** leaves them. Settings stored in a form this version cannot read are not replaced silently: the popup refuses to start and leads to the settings page, which shows the defaults and saves them at the first change. Only the extension's own pages may read or change the settings, start, stop or export; a page's content script may only report steps.

- **Dossier d'export**: the sub-folder of the browser's Downloads folder where exports land, `stepcapture` by default. It stays under Downloads, since the extension writes through the browser's downloads. A path that leaves it (`..`, a leading `/`, a drive letter) or a name the browser's downloads refuse or rename is refused, and the page says why: `<>:"|?*%`, a control or invisible character (zero-width space, direction marks), a name that starts or ends with a space, a dot or `~`, Windows' reserved names (`CON`, `NUL`, `COM1`..., `desktop.ini`, `thumbs.db`) and the extensions Windows runs (`.lnk`, `.local`, `.url`, `.scf`, `.{...}`). These rules were measured in Chromium name by name; `e2e/settings.e2e.ts` replays the table. An export that fails all the same says why in the popup.
- **Masquer les valeurs saisies par défaut**: ticks the popup's mask checkbox in advance, and masks an element card copied with no recording. Passwords are masked either way.
- **Captures d'écran**: PNG (default) or JPEG (quality 90). The tab is always captured as PNG, at once; a JPEG is encoded from it afterwards. It applies to the screenshots stored from then on; each image is exported with the extension of its own format.
- **Raccourcis**: read only, see above.

## Record

1. Open the application on the page where the test starts.
2. Open the extension (`Alt+Shift+S`, or its toolbar icon), name the scenario, tick **Masquer toutes les valeurs saisies** if typed values must not be kept (the settings can tick it in advance), then **Démarrer l'enregistrement**. The popup then shows the scenario's name, its state and step count, and each step on two lines: what it acted on, then its role, the value typed (masked if masked), where it sits (its row and column in a table, its list and position in it, its group, else its dialog), or the expected result.
3. Run the test by hand. Clicks, typed fields (written once the field is left or the next action starts), selects, checkboxes, form submissions and page loads, single-page route changes included, each become a step, with a screenshot of the tab taken just after it. The screenshot of a typed field is taken the moment the field is left, before what the Enter or the click that leaves it sets off.
4. To record a check, press `Alt+Shift+E` or **Pointer un résultat attendu**, click the element that proves it (the click does not reach the application, `Esc` cancels), and write the expected result in the prompt.
5. **Terminer**, review the list, delete a wrong step with `×`, **Reprendre** if a step is missing, then **Valider et exporter**.

The export lands in `Downloads/<export folder>/<date>_<scenario>/`, `Downloads/stepcapture/...` by default:

- `steps.md`: the scenario for an agent, one section per step.
- `steps.json`: the same data, structured.
- `step-NN.png` or `step-NN.jpg`: the screenshot after step NN, in the format set when it was taken; `steps.md` and `steps.json` name each file as written.

Exporting the same recording again replaces these files. An image of a step deleted since the previous export stays in the folder; `steps.md` and `steps.json` no longer name it. An export made before the export folder changed stays where it was written.

Hand the folder to the agent writing the test, with the project's conventions (page classes, glue, XPath style).

## Replay an export

```sh
bun run replay <export>/steps.json --base-url https://test.example.ch
```

A developer tool, run with Bun and Playwright (`scripts/replay.ts`, `scripts/replay-step.ts`), never on a tester's workstation and never part of `dist/`. It replays `steps.json` in Playwright's Chromium and prints one line per step, then a summary:

- `✓` the first XPath candidate finds exactly one element; `!` only a later one does (fragile locator); `✗` none does (lost step), or the step fails (an action Playwright cannot run, a page that does not load, an expectation that does not hold).
- Each action is performed so the next step meets the page it was recorded on. A `navigate` step the previous action reached is not loaded again; one it did not reach is loaded directly and marked `!`.
- An `expect` step compares the recorded text, visibility, disabled state, value and checked state with the live element until they match or the timeout elapses.
- Waits follow `--timeout <ms>` (5 seconds by default): a target the page renders late is found, an absent one is reported lost once the time is out. When a lower-ranked candidate matches first, the first candidate gets half a second more before the step settles on the other.
- Dialogs (`alert`, `confirm`, `prompt`) are accepted, since the recording does not say what the tester answered; the line says `dialog accepted`.
- Not replayed, said on the line and counted, not failed: a masked value (`••••`) and a file input (the browser records only `C:\fakepath\<name>`).
- A select is set by its options' visible text. The recorded value joins the chosen texts with `, `: an option whose whole text equals it is chosen, otherwise it is split on `, `, so several chosen options whose own texts hold `, ` cannot be replayed.
- A step recorded in a frame is looked up in the frame of the same URL.
- `--base-url` moves the recorded application's origin, the origin of the first `navigate` step; a URL on another host (a sign-in page, a cross-origin frame) is kept. `--headed` shows the browser.

The exit code is 1 when a step is lost or fails, 2 on a wrong command line.

## What a step holds

- The action and the page path.
- The target: role or tag, accessible name, label, nearest heading before it, opening tag, and for a check its visibility, disabled state, value and text at that moment.
- Up to four XPath candidates, each with the number of elements it matched on the page at capture. Only candidates that find exactly the element are kept when one exists; otherwise the least ambiguous ones and the absolute path. Kinds, most stable first: test attribute (`data-testid` and kin), `id` unless it looks generated (`mat-input-3`, `:r1:`, long digit runs), `name`, label (around the field, by `for`, or just before it), `aria-label`, visible text for buttons, links, options and leaf elements, `placeholder`, then the same anchored under the nearest heading or legend of an ancestor (`//div[./h6[normalize-space()='Personal Details']]//button[@type='submit']`).
- Its `context`: the structures it sits in, outermost first, each with its `kind`; `[]` when none. `steps.md` writes one line per structure, `- in dialog "Nouveau dossier"` then `- in listbox "Canton" opened from combobox "Canton", item 2 of 3`. Names are accessible names; a text taken from the page follows the mask as a table cell's does (below). They are found by walking up from the element, never by searching the page, except one attribute query for a list that pops up.
  - `dialog`: a `<dialog>`, a `dialog` or `alertdialog` role, or `aria-modal="true"`; its `role`, its `name`, and when it has none, the first `heading` in it.
  - `form`: a `<form>` or `form` role, its `name`, and when it has none, the `heading` or `<legend>` that opens it, else a heading among the three elements before it or before one of its first three ancestors; a form with neither is left out.
  - `group`: a `<fieldset>` by its `<legend>`, a `group` or `radiogroup` role by its label; an unnamed group is left out. A form or group named as the structure just outside it is left out: a fieldset that names its form, a form titled as its dialog.
  - `list`: for an element in an item of a list (`ul`/`ol`/`li`, `list`/`listitem`, `listbox`/`option`, `menu` or `menubar`/`menuitem`, `tree`/`treeitem`, `tablist`/`tab`), the list's `role` and `name`, and `item`: its 1-based `index` and the item count `of` within its set (the list, or the `group` in it: an optgroup, a tree level), and the item's own `text` when the element is only a part of the item (a button in an attachment's row), else `""`. A virtualised list renders a few items: `aria-posinset` and `aria-setsize` give the true ones, and an unknown count (`aria-setsize="-1"`, or absent beside `aria-posinset`) is `null`. Only the innermost list is kept. A `listbox`, `menu` or `tree` that pops up away from its control (Angular Material puts a select's panel and a menu in an overlay at the end of `body`) gives its `owner`, the element whose `aria-controls` or `aria-owns` names the list, or whose `aria-activedescendant` names the item: its `role` and its label, without the text inside it, since a combobox's text is its value. The structures around the owner then follow, so an option of a select in a dialog is said to be in that dialog. `owner` is `null` otherwise.
  - `table`: for an element inside a table cell (a native `<table>`, or an ARIA `table`, `grid` or `treegrid` built from other elements): the table's caption (`<caption>`, else `aria-labelledby`, else `aria-label`), the column's 1-based index and header, and the row's 1-based index among the body rows, their count, and every cell's text under its column header. Cell text is what the tester sees: hidden content left out, a line break or a block child read as a space, a typed field masked as the step's own value is, a checkbox `[x]` or `[ ]`, a button its label, a hidden input nothing; each text is cut at 200 characters. Header rows are those of `<thead>`, else the leading rows of column headers, plus a data grid's filter row; a header spanning several columns labels each. Footer rows (`<tfoot>`) are not counted, and a target in one has no `table` entry. Columns count `colspan` and the `rowspan` of rows above in the same row group. A layout table (`role="presentation"`) inside a cell is part of that cell. Rows a grid splits in parts sharing one `aria-rowindex` (pinned columns) are read as one row. Where the table's indexes contradict each other, there is no `table` entry: a wrong position would be worse than none. A virtualised grid renders a few rows and columns only: a cell's `aria-colindex` gives its column, and a row's `aria-rowindex` with the grid's `aria-rowcount`, less the header rows, give the row and the count; when the count is unknown (`aria-rowcount` absent or `-1` while rows carry `aria-rowindex`) `row.of` is `null` and `steps.md` writes `row 41` alone. An absent caption or header is an empty string; a header cell has `row: null`. `steps.md` writes it as `- in table "Dossiers en cours", row 5 of 42, column "Statut"` followed by the row, `N°: 2024-118 · Statut: En attente`.
- The largest ancestor of the element whose cleaned HTML fits 2000 characters, without scripts, styles, handlers or SVG drawing, the element marked `data-stepcapture-target`.
- Neither the opening tag nor that HTML keeps the attributes other extensions write on the tester's browser: Dashlane, LastPass, 1Password, Grammarly, LanguageTool, Microsoft Editor.

## Permissions and network

What `manifest.json` asks for, and why:

| Permission | Used for |
|---|---|
| `<all_urls>` host access, content script in every frame | Listening to the tester's clicks and fields on the application under test, whatever its address; `captureVisibleTab` needs host access too |
| `tabs` | Following the recorded tab's page loads and taking its screenshot |
| `storage`, `unlimitedStorage` | Keeping the steps and screenshots in the browser until export or **Effacer**, and the settings until changed |
| `downloads` | Writing the export to the downloads folder, and an element's card where the page refuses the copy |

The extension sends nothing over the network. Its pages and service worker run under `connect-src 'none'` (`content_security_policy` in the manifest), which the browser enforces: any request from them fails. The content script (`content.js`, one self-contained file) runs under the page's own policy instead; it makes no request and loads nothing. The extension exposes no web-accessible resource, so a page cannot probe for its files. The build refuses an output that holds a network call (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`).

The service worker bundles one library, zod, to check every message a page sends it and every recording it reads back from storage. zod can compile its checks with `new Function`; Stepcapture turns that off (`jitless`), the browser's policy for extensions refuses it in any case, and the end-to-end check fails if the service worker reports such a refusal. The content script, the popup and the settings page hold no library: the settings they show are read and saved through the service worker, which checks them with zod. Recording starts only when the tester presses **Démarrer**, and only in the tab where they pressed it. The element card asks for no clipboard permission: the content script writes it with the page's own `navigator.clipboard`, in the user activation of the click that chose the element.

## Copy one element for a conversation

Without a recording, or during one, press `Alt+Shift+F`, or **Capturer un élément** in the popup, and click an element of the page. The page says which pointing is on; the click, or the double click, does not reach the application, and `Esc` cancels. The last shortcut pressed wins: `Alt+Shift+F` during an `Alt+Shift+E` pointing turns it into a copy, and the reverse. The element is described as a step target is (role, name, label, heading, tag, state, XPath candidates counted on the page, the structures it sits in (dialog, form, group, list item, table row and column), the DOM around it) in a section that starts with `## Element:`. With no name, the heading gives its visible text. The image shows the element outlined in its surroundings (up to 960 × 540 CSS pixels of the visible page). Both go to the clipboard, the text and the image, and the page says `Élément copié. Collez-le dans votre conversation.` Then paste it into the conversation with the agent. When no screenshot could be taken, the text goes alone, says why under `- screenshot: none`, and the page says so.

- A page that refuses the copy (not served over HTTPS or from the local machine, a `Permissions-Policy` that forbids `clipboard-write`, a page without focus) gets the card as files instead, `Downloads/<export folder>/<date>_element-<role>-<name>/element.md` and `element.png`, and the page says `Copie impossible sur cette page. Fiche enregistrée dans Téléchargements/<export folder>.` The same element saved twice within one second is the same card: the second replaces the first.
- During a recording the card adds no step, and it follows **Masquer toutes les valeurs saisies**, in any tab; with no recording it follows **Masquer les valeurs saisies par défaut**. A password is always masked.
- Only the top page is pointed at. While pointing, for both shortcuts, a click over a frame (`iframe`, `frame`, `object`, `embed`, also inside an open shadow root) does not reach it and names the frame itself. A frame inside a closed shadow root is out of reach: a click there goes to the application.
- On a page that the extension cannot reach (a browser page, the extension store, a tab opened before Stepcapture was installed or updated: reload it), the toolbar icon shows `!` and its tooltip says why; so does `Alt+Shift+E` with no recording. The badge shows only when the Stepcapture icon is pinned in the toolbar; otherwise it is on the icon inside the extensions menu.

## Data

The browser's local storage (`chrome.storage.local`) holds the recording, its screenshots and the settings, never its synced storage, which would send them to the browser vendor's servers.

The screenshots and DOM blocks hold what the page shows. Record on a test environment with test data, and send the export only to a model the client has approved. Passwords are always masked; the mask option masks every typed and selected value. URLs are kept with their query string.

## Limits

- The recorder runs in every frame; pointing at a check works in the top frame only.
- XPath does not enter shadow DOM: a step inside a shadow root gets candidates that may not match.
- Hover, drag, scroll and keyboard shortcuts are not steps.
- A screenshot needs the recorded tab to be the visible one; a step taken while it is hidden says so instead.
- A recording follows the tab it started in. It ends when that tab is closed or the browser restarts; **Reprendre** then continues it in the active tab.
- A field left by the Enter that submits it is captured as the page starts to change: on an application that answers at once, its screenshot may show the next page. The step's value is exact either way.
- The attributes of other extensions are known by their prefix: Dashlane's were seen on a real recording, the others come from common practice. An extension outside that list still shows in the export.
- The XPath kinds and the generated-id pattern come from common practice, not from the client's markup: check them on the first real scenarios.

## Validation

```sh
bun run check
bun run verify:live
```

`bun run check` runs the typecheck (`tsgo`, strict), the lint (`oxlint`), the format check (`oxfmt`), the unit tests and the end-to-end check.

The unit tests cover the XPath candidates and their ranking, the element facts, the DOM block and the Markdown, on happy-dom where a DOM is needed (happy-dom has no XPath engine; the counting runs in Chromium). The end-to-end check builds `dist/`, loads it unpacked in Playwright's Chromium and drives the whole flow through the real toolbar popup, opened with `chrome.action.openPopup()` and driven over the DevTools socket (`e2e/kit.ts`), since Playwright does not list the popup as a page: the popup's step lines (a table click by row and column, a password masked), start, a search submitted with Enter, a typed field with a generated id, select, checkbox, password, a click inside a frame, submit, an expected result pointed at and written, a pointing cancelled with Esc and one whose prompt is dismissed, stop, the step list, deleting a step, nothing recorded while stopped, resume, export, a replay of the export with `bun run replay` and of edited copies that show each outcome (a lost locator, a fragile one, an expectation that differs, a page on another host that `--base-url` leaves alone, and demo pages for a late target, a late state, a `confirm()`, a file input and selects), and clear. It checks the steps and their order, the masking, the XPath counts, the screenshots, and the files written to disk, which land in the test profile; nothing passes through the user's Downloads, a temporary file included. `e2e/settings.e2e.ts` drives the settings page and the popup: a refused folder says why, on the page and in the service worker; the export lands in the chosen folder; JPEG gives JPEG files that `steps.md` and `steps.json` name; the mask default ticks the popup's checkbox; the shortcuts shown are those the browser assigned, on the settings page and the popup's buttons, or "not assigned" when another extension holds them; the folder rules agree with what Chromium writes, name by name; each setting saves on its own; the settings survive **Effacer** and a relaunch; unreadable settings block starting and an unreadable recording offers only **Effacer**; a typed field is captured before the page changes even with the settings unread; the main actions stay within a few Tab stops with 36 steps; a content script is refused what only the extension's pages may ask. `STEPCAPTURE_SHOTS=<folder>` makes it write screenshots of each popup and settings state there. `e2e/copy-element.e2e.ts` sends the page the message the copy shortcut sends, clicks an element and reads the clipboard back: both types, the card's text and table row, the outlined image and its pixels, the swallowed click and double click, frames (also in a shadow root) for both pointings, the switch between pointings, `Esc`, masking in any tab and, with no recording, as the settings say, the popup's button, no step added to a recording, the message kept out of captures, the requests refused to a sub-frame, and the files of a page that forbids the copy or is not a secure context, in the settings' export folder. `e2e/context.e2e.ts` records on a page built as Angular Material renders it, with values masked: tabs, a list of attachments whose comment is typed, a confirmation dialog and the card of its button, a virtualised listbox, a menu and a select whose panels sit in the overlay at the end of `body`, a select whose panel follows its trigger, a dialog holding a form, a radio group and a fieldset; it checks each step's `context`, the popup's lines kept to one line, `steps.md` and `steps.json` on disk, and a replay of the export. A fifth check (`e2e/worker-update.e2e.ts`) installs the build in a folder, lets the browser store its service worker, replaces the folder with a changed build and relaunches on the same profile: the new worker must run.

`bun run verify:live` covers what Playwright cannot press, the three keyboard shortcuts (the copied card read from the system clipboard with `wl-paste`), with native keyboard and mouse in a shown Chromium.
