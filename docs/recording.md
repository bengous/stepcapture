# Recording, the export and the element card in detail

What the [README](../README.md) says in short, in full: what becomes a step, what the popup shows, how the export and an element card reach the disk or the clipboard, the settings, and an update.

## What becomes a step

Each of these becomes a step, with a screenshot of the tab taken just after it:

- A click, on the control that holds the clicked point: a button, a link, a label, a field, or an element with a widget role such as `combobox`, `option`, `menuitem`, `tab`, `treeitem`, `switch`, `slider` or `spinbutton`, so that a click on a select's inner text is the select's; when the release lands away from the press, the click is the pressed element's, since a select that opens on the press, as MUI's does, puts a backdrop under the pointer and the browser would give the click to `body`; a click on an icon drawn in SVG with no such control around it, an icon's `path` in a `span` for instance, is the click on the element the icon is the whole content of, when the drawing is at most 64 px wide and high and no part of it from the clicked one up carries an `id`, `aria-label` or `aria-labelledby`; a part of a larger drawing, a chart's bar or a map's region, or of an icon beside other content, a chip's ×, is the click on that part.
- A typed field, written once the field is left or the next action starts.
- Text typed in an editable element: a rich text editor such as Lexical, ProseMirror or Quill, in an open shadow root too, or in its own frame as TinyMCE's classic mode and CKEditor 4 build it, a document made editable as a whole by `designMode` included: a `fill` step of the editor's root, whose value is its text, a line per paragraph, without the zero-width characters an editor keeps by the caret, written once the focus leaves the editor or the next action starts.
- An option chosen with the keyboard in a select built from other elements: Enter, or Space, on the option that has the focus or that the select names as active, as MUI's, Angular Material's and react-select's are: a click on that option, preceded by a click on the select when a key opened it, as a pointer would have made them.
- A select, a checkbox, a form submission and a page load, single-page route changes included.

The screenshot of a typed field is taken the moment the field is left, before what the Enter or the click that leaves it sets off.

The popup shows the scenario's name, its state and step count, and each step on two lines: what it acted on, then its role, the value typed (masked if masked), where it sits (its row and column in a table, its list and position in it, its group, else its dialog), or the expected result.

## The export

The export is one file, `Downloads/<export folder>/<date>_<scenario>.zip`, `Downloads/stepcapture/...` by default. Its files sit at its root, so that Windows' **Extract All**, which proposes a folder named after the zip, gives one folder `<date>_<scenario>` holding them:

- `steps.md`: the scenario for an agent, one section per step.
- `steps.json`: the same data, structured.
- `step-NN.png` or `step-NN.jpg`: the screenshot after step NN, in the format set when it was taken; `steps.md` and `steps.json` name each file as it is in the zip.

The files are stored uncompressed (the screenshots are PNG or JPEG, already compressed), which every unzip tool reads. Exporting the same recording again replaces the zip. An export made before the export folder changed stays where it was written.

The popup says what the browser did with the file, not what was asked: `Exporté :` and the path it was written to, or that the export was cancelled or failed, with the reason the browser gives; the recording is kept either way and **Valider et exporter** tries again. While the zip is built (some seconds for a long recording), it says `Préparation de l'export…`. It says each of these again when it is opened later, until a step is deleted or the recording is started again, resumed or cleared; the other actions wait for the zip to be built. A browser set to ask where to save each file (Chrome's and Edge's `PromptForDownloadLocation` policy, or the setting "Ask where to save each file") opens one save dialog for the export; the tester may pick another folder or name, and the popup gives the path chosen. The service worker may be stopped while the dialog stays open: the browser wakes it when the download ends, and the popup shows the outcome, at once if it is open, or when it is opened again. The toolbar popup stays open beside the dialog and closes when the tester answers it: opened again, it says what became of the file. A single export holds at most about 380 MB, as one data URL is the way a service worker hands a file to the browser's downloads; past that the popup says so.

`e2e/download-prompt.ts` is a probe, outside `bun run check`, of what a profile that asks where to save each file does with an export or a card, in Playwright's Chromium, Chromium or Brave, headless or shown in the agentws session where its dialogs are answered by hand: each download's progress, whether the service worker runs while a dialog is open, what the popup or the page says, and the zip checked against its `steps.md`. Edge and Windows' own save dialog are not measured there.

## Copy one element

Without a recording, or during one, press `Alt+Shift+F`, or **Capturer un élément** in the popup, and click an element of the page. The page says which pointing is on; the click, or the double click, does not reach the application, and `Esc` cancels. The last shortcut pressed wins: `Alt+Shift+F` during an `Alt+Shift+E` pointing turns it into a copy, and the reverse. The element is described as a step target is (role, name, label, heading, tag, state, XPath candidates counted on the page, the structures it sits in (dialog, form, group, list item, table row and column), the DOM around it) in a section that starts with `## Element:`. With no name, the heading gives its visible text. The image shows the element outlined in its surroundings (up to 960 × 540 CSS pixels of the visible page). Both go to the clipboard, the text and the image, and the page says `Élément copié. Collez-le dans votre conversation.` Then paste it into the conversation with the agent. When no screenshot could be taken, the text goes alone, says why under `- screenshot: none`, and the page says so.

- A page that refuses the copy (not served over HTTPS or from the local machine, a `Permissions-Policy` that forbids `clipboard-write`, a page without focus) gets the card as files instead, `Downloads/<export folder>/<date>_element-<role>-<name>/element.md` and `element.png`. Once the browser has written or dropped both, the page says where they are, `Copie impossible sur cette page. Fiche enregistrée dans <folder>.`, with the folder the browser wrote them to, or which file was cancelled or failed, or refused by the browser before it started (`Fiche incomplète : element.png annulé ; element.md enregistré dans <folder>.`). A browser that asks where to save each file asks once per file. While the page shows the prompt of a pointing, that message is left out. The same element saved twice within one second is the same card: the second replaces the first.
- During a recording the card adds no step, and it follows **Masquer toutes les valeurs saisies**, in any tab; with no recording it follows **Masquer les valeurs saisies par défaut**. A password is always masked.
- Only the top page is pointed at. While pointing, for both shortcuts, a click over a frame (`iframe`, `frame`, `object`, `embed`, also inside an open shadow root) does not reach it and names the frame itself. A frame inside a closed shadow root is out of reach: a click there goes to the application.
- On a page that the extension cannot reach (a browser page, the extension store, a tab opened before Stepcapture was installed or updated: reload it), the toolbar icon shows `!` and its tooltip says why; so does `Alt+Shift+E` with no recording. The badge shows only when the Stepcapture icon is pinned in the toolbar; otherwise it is on the icon inside the extensions menu.

## Settings

The gear in the popup, or **Options** on the extension's page in the browser, opens the settings page. Each setting is saved on its own as soon as it changes, the folder as it is typed once it is valid, in the browser's local storage beside the recording; **Effacer** leaves them. Settings stored in a form this version cannot read are not replaced silently: the popup refuses to start and leads to the settings page, which shows the defaults and saves them at the first change. Only the extension's own pages may read or change the settings, start, stop or export; a page's content script may only report steps.

- **Dossier d'export**: the sub-folder of the browser's Downloads folder where the export zips and the element cards' files land, `stepcapture` by default. It stays under Downloads, since the extension writes through the browser's downloads. A path that leaves it (`..`, a leading `/`, a drive letter) or a name the browser's downloads refuse or rename is refused, and the page says why: `<>:"|?*%`, a control or invisible character (zero-width space, direction marks), a name that starts or ends with a space, a dot or `~`, Windows' reserved names (`CON`, `NUL`, `COM1`..., `desktop.ini`, `thumbs.db`) and the extensions Windows runs (`.lnk`, `.local`, `.url`, `.scf`, `.{...}`). These rules were measured in Chromium name by name; `e2e/settings.e2e.ts` replays the table. An export that fails all the same says why in the popup.
- **Masquer les valeurs saisies par défaut**: ticks the popup's mask checkbox in advance, and masks an element card copied with no recording. Passwords are masked either way.
- **Captures d'écran**: PNG (default) or JPEG (quality 90). The tab is always captured as PNG, at once; a JPEG is encoded from it afterwards, with the covers of masked values ([masking](masking.md)). It applies to the screenshots stored from then on; each image is exported with the extension of its own format.
- **Raccourcis**: read only, see [Keys](#keys).

## Keys

The keys are suggested ones: `Alt+Shift+S` (open the popup), `Alt+Shift+E` (point at an expected result) and `Alt+Shift+F` (capture an element). The browser assigns each only if no other extension holds it when Stepcapture is installed, and leaves some keys unassigned anyway (Chromium refuses `Alt+Shift+C`); a key left unassigned stays so even once freed. The settings page lists the keys the browser really assigned, says when one is not, and opens `chrome://extensions/shortcuts` (`edge://`, `brave://`), where they are set.

## Update

- A new version: replace the folder's contents with the new `dist/` and relaunch the browser. Export or clear a recording in progress before updating: a recording stored by an earlier version may no longer read, and the popup then says so and offers only **Effacer**. The service worker's file name (`background-<hash>.js`) and the fourth part of the version (`<version>.<number>`, shown as `<version>`) follow the worker's code, since a browser keeps the worker it registered while both are unchanged. A settings tab left open across the update gets no answer from the extension until the browser is closed and reopened; the page and the popup then say so.
