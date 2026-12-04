# Stepcapture: a manual browser test recorded for agents

A Chrome, Edge and Brave extension: what it records, the export format and the permissions are in `README.md`. Built for the SCS mission (État de Vaud), whose testers run Windows with no Node or Bun and whose IT decides what the browser may load; the README is the document that IT reads.

## The deliverable is `dist/`

- `bun run build` writes `dist/`, the unpacked folder a browser loads and the one handed to testers. Source is `src/`; `dist/` is never edited.
- The build output stays readable: no minification, since the client's IT may read what it loads.
- The build derives the service worker's file name and the fourth part of the manifest `version` from the worker's code (`scripts/worker-file.ts`). A browser registers a worker again only when the version differs from the one it registered, and keeps its code when the script URL is the same: an extension replaced in its folder would run its old worker under an unchanged file name, and none under a new name with an unchanged version. `e2e/worker-update.e2e.ts` holds both.
- The runtime sends nothing over the network. The README promises it to the client's IT and `connect-src 'none'` enforces it for the popup and the service worker only; the content script runs under the page's policy, so that promise rests on its code. The build refuses an output that holds a network call (`FORBIDDEN` in `scripts/build.ts`): a runtime dependency must pass it.
- The MV3 CSP forbids `eval` and `new Function`. zod, the one runtime dependency, compiles its parsers with `new Function` unless `z.config({ jitless: true })` ran first (`src/zod.ts`, which every schema imports `z` from); it reaches its constructor through an alias the build check cannot see, so the proof is the end-to-end check that the service worker logs no CSP refusal.
- zod stays out of the content script, which runs in every frame of every page: the recorder imports `src/ask.ts` and types only, and the service worker alone parses (`RequestSchema`, `SessionSchema`).
- A runtime dependency goes in `dependencies`, a tool in `devDependencies`: the Brave installer builds with the first only.
- The content script is one classic script (`iife`): a manifest content script cannot import, and a module it loaded from the extension would have to be web-accessible, which lets any page detect the extension.
- The element card is written to the clipboard by the content script, in the activation of the click that chose the element, with promises as `ClipboardItem` values while the service worker captures and crops: that is why no `clipboardWrite` permission is needed. Chromium refuses a clipboard write that comes more than about 5 s after the click (measured: accepted at 2 s, refused at 6 s): the write starts at once, and the text-only retry when there is no image comes within that window.
- The export is one zip of stored entries (`src/zip.ts`), handed to `chrome.downloads` as a data URL: a service worker has no `URL.createObjectURL`, and a string caps the zip near 380 MiB (measured: 300 MB downloads, 500 MB gets no URL). A browser set to ask where to save each file (`PromptForDownloadLocation`) ignores `saveAs: false`, so every download may wait on a dialog longer than the worker lives: the export and the card files are followed in storage (`export`, `cards`, `src/downloads.ts`) and settled from `chrome.downloads.onChanged`, which wakes the worker. The popup and the page say what the browser reports, never what was asked. `e2e/download-prompt.ts` measures it with real dialogs. An export holds `serial` while its zip builds, seconds for a long recording, and stores `export` as `"preparing"`: what the popup asks as it opens must not wait on `serial` (`endIfTabGone` reads a stopped recording outside it), or a popup opened meanwhile shows nothing until the build ends.
- Chromium leaves some suggested keys unassigned with no error (`Alt+Shift+C`, `Alt+Shift+X`, `Alt+Shift+P` on a fresh profile): check a new command's key with `chrome.commands.getAll()` in a launched profile.
- `src/manifest.ts` is the manifest. Bump its `VERSION` with each change that ships; its `key` fixes the ID `dfbdjffmipjbpnkljiabijmhmclgmdjn`, on which the user's toolbar pin and shortcuts depend.

## Types

- `src/session.ts` holds the recording as stored and as exported, as zod schemas the types come from: its field names and values are the `steps.json` format agents read. Tighten a schema there; change a field only as an export format change. A schema drops the keys it does not name, so a field missing there never reaches storage.
- A typed field becomes a step only once it is left, often by what changes the page. Its capture races that page change, so it starts the moment the step reaches the service worker, before any storage read and not when the step's turn comes (`handlePage` in `src/background.ts`, `captureFor` in `src/shots.ts`). Nothing is captured while the tester types.
- The settings live in `chrome.storage.local` under `settings`, never `storage.sync` (the network promise). `src/settings.ts` holds their schema and is the service worker's only reader; the popup and the options page hold no library, so they take the shape and defaults from `src/defaults.ts` and the command names from `src/commands.ts`, and read and save through `getSettings` / `saveSettings`. A capture never waits on them: the tab is captured as PNG at once and `stored` (`src/shots.ts`) encodes a JPEG afterwards when they ask for it. Requests other than `status` and `step` are answered only to the extension's own pages (`fromExtensionPage` in `src/background.ts`).
- `src/messages.ts` holds every request between popup, page and service worker with its reply. A new request starts in `RequestSchema` there: the service worker's `handle` then fails to compile until it answers it with the promised reply.
- `tsconfig.json` checks the runtime (`chrome`, DOM, no Bun); `tsconfig.tools.json` checks tests, `e2e/` and `scripts/` (Bun).

## Tests

`bun run check` runs the typecheck, the lint, the format check, the unit tests and the headless flow. The behavior, from headless flow to the user's Brave, is the `verify-stepcapture` skill.

- happy-dom has no XPath engine: XPath generation and ranking are pure and take a `count` function, faked in unit tests; the real counts run in Chromium.
- Playwright does not list the toolbar popup as a page. `e2e/kit.ts` opens it with `chrome.action.openPopup()` and drives it over its DevTools socket.
- A test never writes to the user's real `~/Downloads`. `e2e/kit.ts` gives the test profile its own downloads folder and its own XDG download folder, where Chromium stages each download; keep both, and the two checks of `e2e/extension.e2e.ts` that hold them.
- A Playwright connection (`launchPersistentContext`, `connectOverCDP`) takes over the browser's download behavior: files get random names or never complete. Read an export from a browser no Playwright client has touched, or from the test profile.
- Playwright cannot press a browser command: the shortcuts are checked by `e2e/live-check.ts`, a shown Chromium in the agentws session (`--ozone-platform=wayland`) driven by `agentws key`, `type`, `move`, `click`.

## Live checks and demos

- In the agentws Brave, extension downloads stop at their temporary name; the user's own Brave writes them. An export check in Brave runs in the user's Brave, by the user.
- The page's `prompt()` closes on a native click under the agentws Wayland session: `e2e/live-check.ts` answers it through Playwright's `dialog` event, and a video of the run says so.
