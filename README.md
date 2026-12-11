# Stepcapture

A Chrome and Edge extension that records a manual browser test as steps an agent can read. At each click, typed field or page load it keeps what the tester did, the element it acted on (role, accessible name, label, heading above it, state), XPath candidates counted on the live page, the HTML around the element, and a screenshot. The tester can point at an element and write the expected result in their own words. The export is one zip file on disk, which the tester hands to the agent writing the automated test; nothing leaves the machine.

![A tester records a form with values masked, points at the confirmation to write the expected result, exports the zip and reads its steps.md, then copies one element for a conversation](docs/demo.gif)

The demo runs on the repository's demo application, with native keys and pointer in Chromium; `scripts/demo.ts` records it.

## Two promises

**Nothing is sent over the network.** The extension makes no request and loads nothing: its pages and service worker run under a policy the browser enforces that forbids any request, the script it puts in pages makes none, and the build refuses an output that holds a network call. The export is a file the tester hands over. See [Network](#network).

**What the tester asks to mask does not come out.** Masking is an option, off unless the tester turns it on: with **Masquer toutes les valeurs saisies** ticked in the popup when the recording starts (or ticked in advance by the settings), every value typed or chosen becomes `••••` in `steps.html`, `steps.md`, `steps.json`, the popup and an element card, and a grey box marked `••••` in the screenshots. Passwords are masked whether the box is ticked or not. The mask hides what the tester types and chooses, not the page: what stays visible is listed under [What stays visible](#what-stays-visible).

## Install

1. Get the extension's folder: unzip a [release](https://github.com/bengous/stepcapture/releases)'s `stepcapture-<version>.zip`, or build it (`bun run build` writes `dist/`). Keep the folder in place: the browser reads it at each launch. Each change merged here that changes the extension is released, with notes for testers on what changed; the version shows on the extension's page.
2. Open `chrome://extensions` (`edge://extensions` in Edge), turn on developer mode, **Load unpacked**, and choose the folder. On a managed workstation the browser's enterprise policies decide whether unpacked extensions may load (`ExtensionInstallAllowlist`, `ExtensionSettings`, `DeveloperToolsAvailability`).
3. Optionally pin Stepcapture to the toolbar: its badge, which says when a page cannot be recorded, shows there.

The keys: `Alt+Shift+S` opens Stepcapture (the side panel, or the popup, as the settings choose), `Alt+Shift+E` points at an expected result, `Alt+Shift+F` copies an element. The browser assigns a key only if no other extension holds it; the settings page lists the keys really assigned and opens the browser's shortcuts page, where they are set ([Keys](docs/recording.md#keys)).

To update, replace the folder's contents with the new version and relaunch the browser. Export or clear a recording in progress first: one stored by an earlier version may no longer read, and the popup then offers only **Effacer** ([Update](docs/recording.md#update)).

The extension needs Chrome or Edge 126 or later. It is checked in Chromium, on the repository's pages and on third-party sites; Edge loads the same folder but is not part of those checks.

## Record a test

1. Open the application on the page where the test starts.
2. Open the extension (`Alt+Shift+S`, or its toolbar icon): by default it opens in Chrome's side panel, which stays open while you test. Name the scenario, tick **Masquer toutes les valeurs saisies** if typed values must not be kept (it starts unticked unless the settings tick it in advance; its hint on what stays visible shows once it is ticked), then **Démarrer l'enregistrement**.
3. Run the test by hand. Each click, typed field, text typed in a rich text editor, option chosen, select, checkbox, form submission and page load becomes a step, with a screenshot of the tab taken just after it. The side panel lists the steps as they come, under **Étant donné**, **Quand** and **Alors**, with the last screenshot; the popup, or a widget you drag anywhere on the page, can show the recording instead ([Where the recording shows](docs/recording.md#where-the-recording-shows)). What counts as a click's element and when a typed value is written: [What becomes a step](docs/recording.md#what-becomes-a-step).
4. To record a check, press `Alt+Shift+E` or **Pointer un résultat attendu**, click the element that proves it (the click does not reach the application, `Esc` cancels), and write the expected result in the small card that opens under it: `Entrée` adds it, `Échap` or a click outside cancels and adds no step. No screenshot shows the card.
5. **Terminer**, review the list, delete a wrong step with `×`, **Reprendre** if a step is missing, then **Valider et exporter**.

The export is one file, `Downloads/stepcapture/<date>_<scenario>.zip`, or `<date>_<scenario>.zip` in a folder chosen anywhere on disk (both are settings). Windows' **Extract All** gives one folder holding:

- `steps.html`: the scenario for a person, to open with a double click in any browser: each step with what was done, on what, the expected result, its screenshot, and, folded, what automating it needs. **Modifier** reshapes it there, with no extension: rename and reorder the steps, set some aside, title the parts, comment, mark each step **Étant donné**, **Quand** or **Alors** (guessed, to correct), draw arrows, frames and texts on a screenshot or hide an area of it; **Enregistrer** writes it as a new file that opens and edits the same way, and **Exporter** gives the edited `steps.md`, `steps.json` or a PDF ([The report](docs/report.md));
- `steps.md`: the scenario for an agent, one section per step;
- `steps.json`: the same data, structured ([What a step holds](docs/steps-format.md));
- `step-NN.png` or `step-NN.jpg`: the screenshot after step NN;
- `step-NN-framed.png` or `.jpg`: the same screenshot with the step's element framed in yellow, and, on a large element such as a canvas, a ring where the click landed. A step whose element was no longer on screen when the screenshot was taken has none: the page had changed, the element was removed or scrolled away.

The frame says where the step happened, whatever its kind; the step's verb says what was done. It is drawn where the element stood when the screenshot was taken, after any scroll the action set off, dashed when another element covered it (a dialog the click opened). `steps.html` shows each screenshot as taken with the frame drawn over it, and a switch at the top hides the frames.

The popup says where the browser wrote the zip, or why it did not, and when the chosen folder could not be written, why and that the zip went under Downloads instead; the recording is kept either way, and **Valider et exporter** tries again. Hand the zip, or the folder extracted from it, to the agent writing the test, with the project's conventions (page classes, glue, XPath style). More: [The export](docs/recording.md#the-export).

## Copy one element for a conversation

Press `Alt+Shift+F`, or **Capturer un élément** in the popup, and click an element: its card goes to the clipboard, as text (described as a step's element is, starting with `## Element:`) and as an image of the element outlined in its surroundings. Paste it into the conversation with the agent. It works with or without a recording and adds no step; the click does not reach the application. A page that refuses the clipboard gets the card as two files in the export folder instead, and says where. More: [Copy one element](docs/recording.md#copy-one-element).

## Settings

The gear in the side panel or the popup, or **Options** on the extension's page, opens the settings. Each is saved as soon as it changes, in the browser's local storage; **Effacer** leaves them.

- **Où suivre l'enregistrement**: **Panneau latéral** (default), Chrome's side panel, which the toolbar icon and `Alt+Shift+S` open (pressed again, they close it) and which stays open; it takes its width from the page, so the screenshots are narrower and a site may show its narrower layout; **Fenêtre de l'icône**, the popup, which closes as soon as the page is clicked; or **Widget sur la page**, the popup to start, then a small card in the recorded page that you drag anywhere and fold into a pill, and that no screenshot shows.
- **Dossier sur le disque**: a folder anywhere on disk, picked in the browser's own folder dialog, where the export zip is written. None by default. The browser asks to let Stepcapture edit files in it when it is picked, and gives that access back at each export, on the click of **Valider et exporter** (a browser may ask again there). **Ne plus l'utiliser** sends the export back under Downloads. Brave offers the folder dialog only once `brave://flags/#file-system-access-api` is enabled.
- **Dossier sous Téléchargements**: the sub-folder of Downloads where zips land when no folder on disk is chosen, or when it cannot be written, and where an element's card files always land; `stepcapture` by default. A path that leaves Downloads or a name the browser or Windows would refuse is refused, and the page says why.
- **Masquer les valeurs saisies par défaut**: off by default. Ticks the popup's mask box in advance, and masks an element card copied with no recording.
- **Captures d'écran**: PNG (default) or JPEG (quality 90).
- **Garder aussi chaque capture sans cadre**: on by default, the export holds each screenshot as taken and its framed copy. Off, it holds only the framed image, named `step-NN.png`, which `steps.html` shows. It applies at the next export, to the recording already made too.
- **Raccourcis**: the keys the browser assigned, read only.

Details, and what happens to settings the version cannot read: [Settings](docs/recording.md#settings).

## Before installing

### What the folder holds

`dist/` is a plain folder of readable JavaScript, HTML and CSS, not minified, that the browser loads as is, with nothing else installed: `manifest.json`, the popup and settings pages with `theme.css`, the look they share, `content.js` (the script that records in pages, one self-contained file) and the service worker, `background-<hash>.js`. `fonts/` holds the one thing that is not text: the font files of IBM Plex (`.woff2`) with their licence, which the pages load and the service worker carries, as data, into each report ([The theme](docs/theme.md)). The worker's file name and the fourth part of the version (`<version>.<number>`, shown as `<version>`) follow the worker's code. The manifest's `key` fixes the extension ID, `dfbdjffmipjbpnkljiabijmhmclgmdjn`, wherever the folder lives. The source is TypeScript, in `src/`.

### Permissions

What `manifest.json` asks for, and why:

| Permission | Used for |
|---|---|
| `<all_urls>` host access, content script in every frame | Listening to the tester's clicks and fields on the application under test, whatever its address; `captureVisibleTab` needs host access too. `match_origin_as_fallback` lets the same script run in a frame with no address of its own (`about:blank`, `srcdoc`, and a `data:` or `blob:` frame) when the page that made it is one it runs on: the frame where a rich text editor such as TinyMCE's classic mode or CKEditor 4 types. It adds no permission and reaches no other page: such a frame belongs to the page that made it, and is of its origin unless it is a `data:` frame or a sandboxed one. A `data:` frame's address, which carries its content, is kept in a step as `data:` and its media type only. |
| `sidePanel` | Showing the recording in Chrome's side panel, which stays open while the tester works; the toolbar icon opens it unless the settings choose the popup |
| `tabs` | Following the recorded tab's page loads and taking its screenshot |
| `storage`, `unlimitedStorage` | Keeping the steps and screenshots in the browser until export or **Effacer**, and the settings until changed |
| `downloads` | Writing the export zip to the downloads folder, and an element's card where the page refuses the copy, then reading what became of each download (written, and where, or cancelled) to tell the tester |

The export folder chosen on disk adds no permission to the manifest. It goes through the browser's File System Access API: the tester picks the folder in the browser's own dialog, the browser asks them to let Stepcapture edit files in that folder, and the extension gets access to that one folder and what it holds, nothing else of the disk, nor the folder's path. The browser keeps that access only while the settings page is open: the popup asks it back at each export, on the tester's click on **Valider et exporter**, which Chromium grants without a question; without it, the zip goes under Downloads and the popup says so. The access can be withdrawn in the browser's site settings for the extension, or by **Ne plus l'utiliser**.

### Network

The extension sends nothing over the network. Its pages and service worker run under `connect-src 'none'` (`content_security_policy` in the manifest), which the browser enforces: any request from them fails. The pages' fonts come from the extension's own folder (`font-src 'self'`). `steps.html` carries its own policy, `default-src 'none'`, which runs only the script written in it, named by its hash, and refuses any request: saving and exporting from it write local files. The content script (`content.js`, one self-contained file) runs under the page's own policy instead; it makes no request and loads nothing. The extension exposes no web-accessible resource, so a page cannot probe for its files. The build refuses an output that holds a network call (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`).

The service worker bundles one library, zod, to check every message a page sends it and every recording it reads back from storage. zod can compile its checks with `new Function`; Stepcapture turns that off (`jitless`), the browser's policy for extensions refuses it in any case, and the end-to-end check fails if the service worker reports such a refusal. The content script, the popup and the settings page hold no library: the settings they show are read and saved through the service worker, which checks them with zod. Recording starts only when the tester presses **Démarrer**, and only in the tab where they pressed it. The element card asks for no clipboard permission: the content script writes it with the page's own `navigator.clipboard`, in the user activation of the click that chose the element.

### Data

The browser's local storage (`chrome.storage.local`) holds the recording, its screenshots and the settings, never its synced storage, which would send them to the browser vendor's servers. The folder chosen on disk is kept in the extension's IndexedDB, in the same profile, as the browser's handle on it; its name appears on the settings page and in the popup's line on the last export, never in the export.

The screenshots and DOM blocks hold what the page shows. Record on a test environment with test data, and send the export only to a model that may see that data. Passwords are always masked; the mask option masks every typed and selected value in `steps.html`, `steps.md`, `steps.json`, the popup, an element card and the screenshots ([masking](docs/masking.md)). URLs are kept with their query string, a typed value the application puts there included.

### What stays visible

With the mask option, the recorder remembers each value the tester types or chooses, in the page's memory only, and masks it wherever that page, or a frame of its origin, shows it again: in a confirmation, a dialog's title, a table row ([how](docs/masking.md)). A remembered value is known to the page it was typed in and to those frames only. What is not masked, as the page shows it:

- a value the page shows after a page load (a confirmation page reached by a form's submission), in a frame of another origin than the one it was typed in, or in another tab;
- a value the page shows before the tester types or chooses it (a hint, a default, a value kept from an earlier session), in the steps recorded before that, a password's included: a step is written as it is taken, so the value is masked from the step it is typed or chosen in onward, and stays readable before, in the text, the DOM block and the screenshots;
- a value shorter than 4 characters, counted as typed (`Oui`, a two-letter code), where the page repeats it, though not in its own step: masking it there would mask ordinary words everywhere ([matching](docs/masking.md#values-the-page-shows-again));
- a value typed or chosen in a frame, once the page removes that frame (a dialog's frame closed) or the frame loads another document: the page's repeat of it stays readable, in the text and in the screenshots ([Frames](docs/masking.md#frames));
- a value the page shows in another form: a phone number spaced, a date or an amount formatted, a code translated into its label, a letter spelt as two that is not its capital (`œ` as `oe`, Greek's `ᾳ` as `ΑΙ`), a letter written as other characters that Unicode does not take for it (a Devanagari `ऎ` written as `अ` and a vowel sign, a Thai tone mark written after the sara am, `นำ้` for `น้ำ`);
- a value whose letters without their accents are fewer than 4, where the page writes it without them (`ẹ̀ṣẹ̀` typed, `ese` shown; a vowelled Arabic word of three letters shown bare): looking for those letters alone would mask ordinary words;
- the URL, with its query string, and the title of a page load step, which the browser reports, not the page;
- the label of a radio button or a checkbox the tester ticks, which is the application's own, in the step and in an XPath candidate, as are its `value` and the text right after a box that has no label;
- the rank of an option chosen in a select built from other elements: the mask hides the label of the option chosen, not its rank (`item 2 of 3` in its list, the absolute XPath), so whoever knows the list's options can tell the choice from the export ([masking](docs/masking.md#editors-and-options));
- a part of an option chosen shorter than 4 characters inside a longer text or attribute the page writes elsewhere: the dial code of `Switzerland: +41`, a field's title; the field that shows the choice is masked as a value, its own attributes are not;
- an option of a select the page does not mark as one (`role="option"`, or a native `<option>`): its text and attributes are the page's own;
- the attributes of an element that wraps an option alone in the page, when no element around it is marked `role="listbox"`: with no other option, the recorder knows no list to find what wraps it alone;
- the heading and the name of a group of options (a first letter, a country, a category above the options) in a list that no element marks `role="listbox"`, or that labels such a list from outside it (one `listbox` per group, `aria-labelledby` on a heading beside it), and wherever the page writes a group's name again outside the list: only a heading or a name inside a `listbox` is masked as its options are;
- a card that holds its option beside a link, a button or another control (a "Voir les détails" link), when no element marks the cards' list `role="listbox"`: such a card reads as a section of the page, so its title and text stay visible, in the step's heading, an XPath candidate and the DOM block; a card that holds only its title, its text and its option is masked as the option is;
- an option a key chooses without Enter or Space on it (Tab in react-select, an arrow key on Angular Material's closed select), which makes no step ([Limits](#limits));
- what is typed in a field or an editable element inside a closed shadow root, which the recorder cannot see: it makes no step and is not remembered, so the page's repeats of it stay, in the text and in the screenshots.

What else the mask is measured to leave:

- What repeats a typed value is known by its attribute's name ([masking](docs/masking.md)): Angular, Angular Material and React are measured by hand, other libraries are not. Without the mask option, a password the page copies into an attribute of another name or into a text is masked as a remembered value is, from 4 characters on; with it, every typed value is (the list above).
- A screenshot covers a value where a field or the page's text shows it as the field holds it or as the tester typed or chose it, its accents and the Unicode form of its letters aside. A value the page writes otherwise (reformatted, cut, split across elements: the month and year a date picker shows for the date typed, a total, the bare digits of a phone number the field shows as `079 123 45 67`), in an image or a canvas, or after the page is loaded again stays visible in the image; so does a value with no letter or digit (`$$$$-$$$$`) where the page repeats it once no field holds it; so does a field inside a closed shadow root, and a value a custom widget draws beside a field it marks neither as a combobox (`role="combobox"`, `aria-autocomplete`, `aria-haspopup`) nor as opening a listbox, unless the tester chose it as an option in this document, by a click or with Enter or Space on it (a value the page fills in is not remembered). A field under a dialog or a menu is covered on top of it where they overlap: its value would show through a dimmed backdrop.
- With the mask option, every text inside a list the page marks `role="listbox"` is masked, not only its options and the headings of its groups: a button, a search field or a "no result" line the page places in the list comes out masked too (`click button "••••"`), its candidates scoped by the list.
- A password the page shows in a field that never was of type `password` while the page was open, as a page that replaces the field by another one to show it does, and that carries no `autocomplete="current-password"`, is a typed value like any other: masked with the mask option only. A field in a shadow root is known to have been a password field once the tester has typed in it as one.

## Limits

- The recorder runs in every frame, one loaded from an address or one the page made (`about:blank`, `srcdoc`, `data:`, `blob:`); pointing at a check works in the top frame only. Each frame the page makes with no address of its own then holds a recorder, as each frame with an address already did: measured on a page that creates 100 empty `about:blank` frames, creating them takes about 2.5 ms more per frame (640 ms instead of 390 ms in a cloud Chromium) and the tab's memory about 0.23 MB more per frame, of which 0.17 MB is what the browser sets up for any extension script in a frame.
- XPath does not enter shadow DOM: a step inside a shadow root gets candidates that may not match. Its `context` is read through open shadow roots.
- A step is said to be in a dialog (a `- in dialog` line, a `dialog` entry in its `context`) only when the page marks the dialog as one: a `<dialog>`, a `dialog` or `alertdialog` role, or `aria-modal="true"`. A modal the page draws with classes and a backdrop alone is not guessed at: its steps say nothing of it, and a `scoped` XPath candidate may anchor the element under the heading of the page behind it.
- Hover, drag, scroll and keyboard shortcuts are not steps. Of the keys that choose an option in a select built from other elements, only Enter and Space on the option are: Tab, which react-select takes as a choice, and an arrow key that changes a closed select (Angular Material's) make no step, nor does the Enter by which a chat editor sends its message (the editor's step holds what it held as it was left).
- A step in a frame with no address of its own (`about:blank`, `srcdoc`, where TinyMCE's classic mode and CKEditor 4 type) is on the page that made the frame, and its `frameUrl` is the frame's own `about:` address, which every such frame shares: a replay takes the first frame of that address. A frame the page sandboxes without `allow-same-origin` may not read the page that made it: its step's `url` is its own `about:srcdoc` or `about:blank`. A `data:` frame's `url` and `frameUrl` are `data:` and its media type (`data:text/html`), without the content its address carries.
- The widget on the page is taken off the screen for each screenshot and comes back once it is taken: it blinks at each step. A page too busy to draw itself without it within three seconds gets no screenshot for that step, rather than one showing the widget, and the step says why. A modal dialog, a popover or a full-screen element the page opens draws above it. A page that keeps taking the widget out of its document has it back a few times, then not until the next step. On a page whose `<html>` is transformed (`html { transform: … }`), the widget scrolls with the page and leaves the view. It is not printed.
- The card that asks an expected result closes, adding no step, when the page goes to another address by itself while it is open (a redirect, a single-page application changing its route), and when the page takes it out of its document: the next key then says so in the page.
- A screenshot needs the recorded tab to be the visible one; a step taken while it is hidden says so instead.
- A recording follows the tab it started in. It ends when that tab is closed or the browser restarts; **Reprendre** then continues it in the active tab.
- A field left by the Enter that submits it is captured as the page starts to change: on an application that answers at once, its screenshot may show the next page. The step's value is exact either way.
- Such a screenshot keeps the field's grey box where the field stood, over the next view when the image shows it (saucedemo's sign-in). It is never removed: the screen may still show the field after the page dropped it (a view transition draws the old view over the new document), and nothing the recorder can measure tells the two apart.
- A screenshot taken while the page is in a view transition is taken again as soon as the transition ends, and shows the view after it. One that started before the transition is kept as taken: a field left by the click that sends the form keeps the form on its screenshot, framed. The step has no screenshot, and its `steps.md` line says why (`screenshot: none (…)`), when the transition lasts past 3 seconds, or when the page has moved on by the time it ends (another address, or another transition already running): the image would show a page later than the step's. A page that starts a new view transition every moment, with no pause between them, thus has steps without screenshots ([masking](docs/masking.md#in-the-screenshots)).
- A frame that the page draws turned, mirrored or scaled is covered whole in a screenshot when it shows a value, its other text included, and, with the mask option, a frame of another origin so drawn is covered whole in any case: its fields cannot be placed one by one.
- A screenshot can show the page one frame older than the measures its grey boxes come from, while the page changes what it draws as the capture is taken: a value typed an instant before the page turns it into a chip may stay readable where the field drew it, the box standing where the chip is (measured on Angular Material's chip input, typing without a pause after Enter). Typing at a person's pace makes it rarer, not impossible.
- A page that copies a typed value elsewhere with a delay, a preview on a timer or a summary that waits for a pause in typing, can still show the value as it stood some keys earlier when the field is left: what it shows then is not the value, and stays readable in the step's screenshot, beside the grey box of the field, up to all of the value but its last characters (`Secret-Valeur-10` for `Secret-Valeur-1012`). Measured on a page that copies a frame's field every 150 ms, it happened in 3 of 30 fields left at once after the last key, in none of 30 left a quarter of a second after it; with a preview that waits 300 ms after a pause in typing, in 2 of 10 fields where the tester paused halfway and left the field right after the last key.
- The attributes of other extensions are known by their prefix: Dashlane's come from a real recording, the others from common practice. An extension outside that list still shows in the export.
- The XPath kinds and the generated-id pattern come from common practice, not from the markup of the application under test: check them on the first real scenarios.

## More

- [What a step holds](docs/steps-format.md): every field of `steps.json`, the XPath kinds, the context of a step.
- [Masking](docs/masking.md): what the mask covers, in the text and in the screenshots, field by field.
- [Recording, the export and the element card in detail](docs/recording.md).
- [The report](docs/report.md): `steps.html`, what it shows, how it is edited and saved, what it loads, and how to change it.
- [The theme](docs/theme.md): the colours and the font of every screen, and where to change them.
- [Replay an export](docs/replay.md), a developer's check that an export finds its elements again.
- Developing: `AGENTS.md` gives the layout, the commands and the checks. `bun run check` runs the typecheck, the lint, the format check, the unit tests and the headless end-to-end flow, which the CI also runs on every pull request (`.github/workflows/`); `bun run verify:live` presses the shortcuts with native keys in a shown Chromium; `bun run verify:site` records on two third-party pages, needs the network and stays outside `bun run check`; it does not read the screenshots, which are read by eye on a recording of one's own. `bun run bench` (`bench/`) records trap pages and third-party pages with main's build and a change's and reports what differs, before the change is merged; none of it reaches `dist/`. `bun run install:brave` builds `origin/main` into `~/.local/share/stepcapture`, which the maintainer's Brave loads at launch (`--load-extension`).
