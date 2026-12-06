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
- The settings live in `chrome.storage.local` under `settings`, never `storage.sync` (the network promise). `src/settings.ts` holds their schema and is the service worker's only reader; the popup and the options page hold no library, so they take the shape and defaults from `src/defaults.ts` and the command names from `src/commands.ts`, and read and save through `getSettings` / `saveSettings`. A capture never waits on them: the tab is captured as PNG at once and `stored` (`src/shots.ts`) encodes a JPEG afterwards when they ask for it. Requests other than those a page's recorder sends (`isPageRequest` in `src/senders.ts`) are answered only to the extension's own pages (`fromExtensionPage`).
- `src/messages.ts` holds every request between popup, page and service worker with its reply. A new request starts in `RequestSchema` there: the service worker's `handle` then fails to compile until it answers it with the promised reply.
- `tsconfig.json` checks the runtime (`chrome`, DOM, no Bun); `tsconfig.tools.json` checks tests, `e2e/` and `scripts/` (Bun).

## Tests

`bun run check` runs the typecheck, the lint, the format check, the unit tests and the headless flow, on pages `e2e/kit.ts` serves on the loopback: it reaches no other host. It takes about four minutes, up to nine in a cloud session: give the command a timeout of ten, and read its exit code, since the headless flow prints one `ok` or `FAIL` line per check and no total. The behavior, from headless flow to the user's Brave, is the `verify-stepcapture` skill.

- Captures are spaced 600 ms apart (Chrome allows two a second), so Playwright, faster than a tester, outruns them: a step's screenshot then shows a later state. A check that reads a step's image waits until the recording holds that step before acting again (`stepsReach` in `e2e/shot-mask.e2e.ts`).
- happy-dom has no XPath engine: XPath generation and ranking are pure and take a `locate` function (how many elements an XPath finds and where the step's element is among them), faked in unit tests; the real evaluation runs in Chromium (`src/locate.ts`). A third-party page's own candidates are checked by evaluating them on it while it is still the page they were counted on: `steps` in `e2e/site.ts` gives the recording as stored, mid-scenario.
- Playwright does not list the toolbar popup as a page. `e2e/kit.ts` opens it with `chrome.action.openPopup()` and drives it over its DevTools socket.
- A test never writes to the user's real `~/Downloads`. `e2e/kit.ts` gives the test profile its own downloads folder and its own XDG download folder, where Chromium stages each download; keep both, and the two checks of `e2e/extension.e2e.ts` that hold them.
- A Playwright connection (`launchPersistentContext`, `connectOverCDP`) takes over the browser's download behavior: files get random names or never complete. Read an export from a browser no Playwright client has touched, or from the test profile.
- Playwright cannot press a browser command: the shortcuts are checked by `bun run verify:live` (`e2e/live-check.ts`) with native keys, in a shown Chromium on a seat (`e2e/seat.ts`). It takes about thirty seconds, prints fifteen `ok` or `FAIL` lines and no total, and answers by its exit code. Where `agentws` is installed the seat is the agentws session (`--ozone-platform=wayland`, `agentws key`, `type`, `move`, `click`, the clipboard read with `wl-paste`); elsewhere it is a virtual X screen (`e2e/x-seat.ts`): `Xvfb` with no window manager, keys and pointer through the XTEST extension, the clipboard through the X selection, called with `bun:ffi` so that nothing is installed. `--seat agentws|x` chooses.
- The kit gives the browsers it launches a UTF-8 locale when the process has none (`utf8Locale` in `e2e/kit.ts`): under a container's `POSIX`, Chromium writes a download whose name is not ASCII under another name.

## Cloud sessions

A Claude Code cloud session on this repository runs in the `stepcapture` environment, whose setup script is `scripts/cloud-setup.sh`. The environment keeps its own copy: a change to that file is proposed to the environment too, and reaches new sessions once the environment is built again.

- There, `bun install --frozen-lockfile && bun run check` and `bun run verify:live` (on the X seat) pass with no other preparation. The script installs `bsdtar` and links the Chromium revision the pinned Playwright looks for to the one build the image holds (the image sets `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD`). After a Playwright bump, run the script again in the session, from the directory above the checkout: `(cd .. && bash stepcapture/scripts/cloud-setup.sh)`.
- A session started in another environment lacks the link and `bsdtar`: say so, and run the script by hand rather than work around each failure.
- What a check needs is installed by the setup script. A session in Auto mode was refused `apt-get install`, `npm install` and `bun add` of packages outside the lockfile.
- `bun run check` and `bun run verify:live` need no network. The network is limited to the package registries and to the third-party pages a recording is tried on, outside those two: material.angular.dev, mui.com, playground.lexical.dev, prosemirror.net, the-internet.herokuapp.com, www.saucedemo.com, demoqa.com, automationexercise.com, www.w3schools.com, datatables.net, and the hosts their pages load from. Another page needs its host added to the environment, by its owner's approval.
- `bun run verify:site` records on one of them with the extension loaded and says whether the session can (`e2e/site-check.ts`, about fifteen seconds). It is the example to copy for another page: a file anywhere, the scratchpad included, that imports `record` from the checkout's `e2e/site.ts` by its absolute path and is run with `bun FILE.ts` after `bun run build`, since it loads `dist/`; `e2e/site.ts` says what the scenario is handed and what the folder it fills holds.
- Not there: Brave, Edge, Windows, `agentws`. The skill's steps in Brave stay with the user and are reported as left to them. `e2e/download-prompt.ts --headed` answers file dialogs by hand and was not tried on the X seat.

## Live checks and demos

- In the agentws Brave, extension downloads stop at their temporary name; the user's own Brave writes them. An export check in Brave runs in the user's Brave, by the user.
- The page's `prompt()` closes on a native click under the agentws Wayland session: `e2e/live-check.ts` answers it through Playwright's `dialog` event on both seats, and a video of the run says so.

## Keeping these instructions true

This file is loaded into every session on the repository, and what it says is acted on without being checked again. Whoever changes the code keeps it true in the same pull request, without being asked; so with `README.md`, the `verify-stepcapture` skill and any rule under `.claude/rules/`.

- A sentence the change makes false is corrected or removed: a command, a duration, a file name, a limit that no longer holds.
- What cost time to find and the code does not show is added: a browser limit that was measured, a command that was refused, a check that fails for another reason than the code. The fact and its measure, not the account of how it was found.
- What the code or a test already says stays out, and so does the state of the work: issues and pull requests hold that.
- A rule that concerns some files only goes in `.claude/rules/`, with the paths it applies to, rather than lengthen this file.
