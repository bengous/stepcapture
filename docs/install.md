# Install, and what the extension may do

How to install and update Stepcapture, its keys, what its folder holds, the permissions it asks for, why it sends nothing over the network, and where it keeps its data. Back to the [README](../README.md).

## Install

1. Get the extension's folder: unzip a [release](https://github.com/bengous/stepcapture/releases)'s `stepcapture-<version>.zip`, or build it (`bun run build` writes `dist/`). Keep the folder in place: the browser reads it at each launch. Each change merged here that changes the extension is released, with notes for testers on what changed; the version shows on the extension's page.
2. Open `chrome://extensions` (`edge://extensions` in Edge), turn on developer mode, **Load unpacked**, and choose the folder. On a managed workstation the browser's enterprise policies decide whether unpacked extensions may load (`ExtensionInstallAllowlist`, `ExtensionSettings`, `DeveloperToolsAvailability`).
3. Optionally pin Stepcapture to the toolbar: its badge, which says when a page cannot be recorded, shows there.

The keys: `Alt+Shift+S` opens Stepcapture (the side panel, or the popup, as the settings choose), `Alt+Shift+E` points at an expected result, `Alt+Shift+F` copies an element. The browser assigns a key only if no other extension holds it; the settings page lists the keys really assigned and opens the browser's shortcuts page, where they are set ([Keys](recording.md#keys)).

To update, replace the folder's contents with the new version and relaunch the browser. Export or clear a recording in progress first: one stored by an earlier version may no longer read, and the popup then offers only **Effacer** ([Update](recording.md#update)).

The extension needs Chrome or Edge 126 or later. It is checked in Chromium, on the repository's pages and on third-party sites; Edge loads the same folder but is not part of those checks.

## What the folder holds

`dist/` is a plain folder of readable JavaScript, HTML and CSS, not minified, that the browser loads as is, with nothing else installed: `manifest.json`, the popup and settings pages with `theme.css`, the look they share, `content.js` (the script that records in pages, one self-contained file) and the service worker, `background-<hash>.js`. `fonts/` holds the one thing that is not text: the font files of IBM Plex (`.woff2`) with their licence, which the pages load and the service worker carries, as data, into each report ([The theme](theme.md)). The worker's file name and the fourth part of the version (`<version>.<number>`, shown as `<version>`) follow the worker's code. The manifest's `key` fixes the extension ID, `dfbdjffmipjbpnkljiabijmhmclgmdjn`, wherever the folder lives. The source is TypeScript, in `src/`.

## Permissions

What `manifest.json` asks for, and why:

| Permission | Used for |
|---|---|
| `<all_urls>` host access, content script in every frame | Listening to the tester's clicks and fields on the application under test, whatever its address; `captureVisibleTab` needs host access too. `match_origin_as_fallback` lets the same script run in a frame with no address of its own (`about:blank`, `srcdoc`, and a `data:` or `blob:` frame) when the page that made it is one it runs on: the frame where a rich text editor such as TinyMCE's classic mode or CKEditor 4 types. It adds no permission and reaches no other page: such a frame belongs to the page that made it, and is of its origin unless it is a `data:` frame or a sandboxed one. A `data:` frame's address, which carries its content, is kept in a step as `data:` and its media type only. |
| `sidePanel` | Showing the recording in Chrome's side panel, which stays open while the tester works; the toolbar icon opens it unless the settings choose the popup |
| `tabs` | Following the recorded tab's page loads and taking its screenshot |
| `storage`, `unlimitedStorage` | Keeping the steps and screenshots in the browser until export or **Effacer**, and the settings until changed |
| `downloads` | Writing the export zip to the downloads folder, and an element's card where the page refuses the copy, then reading what became of each download (written, and where, or cancelled) to tell the tester |

The export folder chosen on disk adds no permission to the manifest. It goes through the browser's File System Access API: the tester picks the folder in the browser's own dialog, the browser asks them to let Stepcapture edit files in that folder, and the extension gets access to that one folder and what it holds, nothing else of the disk, nor the folder's path. The browser keeps that access only while the settings page is open: the popup asks it back at each export, on the tester's click on **Valider et exporter**, which Chromium grants without a question; without it, the zip goes under Downloads and the popup says so. The access can be withdrawn in the browser's site settings for the extension, or by **Ne plus l'utiliser**.

## Network

**Nothing is sent over the network.** The extension makes no request and loads nothing: its pages and service worker run under a policy the browser enforces that forbids any request, the script it puts in pages makes none, and the build refuses an output that holds a network call. The export is a file the tester hands over.

The extension sends nothing over the network. Its pages and service worker run under `connect-src 'none'` (`content_security_policy` in the manifest), which the browser enforces: any request from them fails. The pages' fonts come from the extension's own folder (`font-src 'self'`). `steps.html` carries its own policy, `default-src 'none'`, which runs only the script written in it, named by its hash, and refuses any request: saving and exporting from it write local files. The content script (`content.js`, one self-contained file) runs under the page's own policy instead; it makes no request and loads nothing. The extension exposes no web-accessible resource, so a page cannot probe for its files. The build refuses an output that holds a network call (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`).

The service worker bundles one library, zod, to check every message a page sends it and every recording it reads back from storage. zod can compile its checks with `new Function`; Stepcapture turns that off (`jitless`), the browser's policy for extensions refuses it in any case, and the end-to-end check fails if the service worker reports such a refusal. The content script, the popup and the settings page hold no library: the settings they show are read and saved through the service worker, which checks them with zod. Recording starts only when the tester presses **Démarrer**, and only in the tab where they pressed it. The element card asks for no clipboard permission: the content script writes it with the page's own `navigator.clipboard`, in the user activation of the click that chose the element.

## Data

The browser's local storage (`chrome.storage.local`) holds the recording, its screenshots and the settings, never its synced storage, which would send them to the browser vendor's servers. The folder chosen on disk is kept in the extension's IndexedDB, in the same profile, as the browser's handle on it; its name appears on the settings page and in the popup's line on the last export, never in the export.

The screenshots and DOM blocks hold what the page shows. Record on a test environment with test data, and send the export only to a model that may see that data. Passwords are always masked; the mask option masks every typed and selected value in `steps.html`, `steps.md`, `steps.json`, the popup, an element card and the screenshots ([masking](masking.md)). URLs are kept with their query string, a typed value the application puts there included.
