# Stepcapture: a manual browser test recorded for agents

A Chrome extension, which Brave loads too: what it records, the export format and the permissions are in `README.md` and the pages under `docs/` it links to. Whoever installs it loads the built folder as is, on Windows as elsewhere, with no Node or Bun, and may read the README and that folder before letting the browser load it.

`src/` has one folder per subject, each with its unit tests; its root holds only what every context imports: the manifest, the command names, the requests (`messages.ts`, `ask.ts`) and `zod.ts`.

| Folder | What it holds |
|---|---|
| `src/recorder/` | the content script (`content.ts`, its entry), its window listeners and the address of the frame it runs in, the controls it tells apart, pointing at an element and the card that asks an expected result, typing |
| `src/mask/` | what the mask hides and the values it remembers |
| `src/element/` | what a step says of its element: role, name, label, context, DOM block |
| `src/xpath/` | the XPath candidates and their ranking |
| `src/screenshots/` | the capture of each step, the covers drawn on masked values, the frame around the step's element (and where the page finds that element at capture), the PNG writer of the images an export adds |
| `src/card/` | the element card, on the page's side and the service worker's |
| `src/export/` | the recording's format (`session.ts`), `steps.md`, the zip, the downloads |
| `src/html-report/` | `steps.html`, the report a person opens and edits: its engine, its templates, its stylesheets, its words, and the page's script (`editor/`) |
| `src/worker/` | the service worker (`background.ts`, its entry), who may ask what, storage, the shortcuts |
| `src/settings/` | the settings' shape, defaults and schema, the export folder |
| `src/pages/` | the side panel, the popup and the settings page, with their html and css |
| `src/widget/` | the widget the recorder draws in the recorded page, and what keeps it out of the screenshots |
| `src/theme/` | the colours and fonts of every screen and of what the extension draws in a page, and the font files |

`e2e/` holds the headless checks (`*.e2e.ts`) and their kit; `bench/` the verification bench (trap pages, third-party scenarios, the comparison with main, the mutations); `scripts/` the build, the e2e runner, the replay, the release, the cloud setup and the README's demo GIF (`scripts/demo.ts`, with `scripts/demo-film.ts`); `.github/workflows/` the CI and the release; `release-notes.d/` the fragments of the next release's notes. A new file goes in its subject's folder, and a rule that covers a whole folder names it with `/**` (`src/mask/**`); the build names the folder of each entry point (`ENTRY_FOLDERS` in `scripts/build.ts`).

This file holds what every change needs. What concerns some files only is a rule under `.claude/rules/`, which names those files in its `paths`: Claude Code loads it when it reads one of them; another agent reads it before changing them.

| Rule | Read it before changing |
|---|---|
| `build.md` | the build, the manifest, the shortcuts, the dependencies |
| `captures.md` | when and how a tab is captured, the settings' effect on images |
| `export-downloads.md` | the export zip, the folder chosen on disk, the card files, what the popup says of a download |
| `element-card.md` | the element card and its clipboard write |
| `settings.md` | the settings, the popup and options pages, who may ask what |
| `recorder.md` | the frames the recorder runs in, its window listeners, a frame's address in a step, what frames share of the mask |
| `html-report.md` | `steps.html`, its templates, its stylesheets, its engine, its script |
| `widget.md` | the side panel, the widget on the page, what the toolbar icon opens, what all three say, the card that asks an expected result |
| `theme.md` | a colour, a font, a stylesheet of the popup, the settings page or the report, what the extension draws in a page |
| `masking.md` | what a step reads from the page (its name, its XPath candidates, the DOM block), and how a value is masked there |
| `screenshot-covers.md` | the grey covers drawn on screenshots |
| `tests.md` | the unit tests, how an XPath is counted, `e2e/`, the live check and its seats, the CI |
| `bench.md` | the verification bench, `bench/` |
| `release.md` | a change to what the build writes (its fragment), `VERSION`, the release script and job |
| `checks.md` | the lint, the unused-code and docs checks, their budgets and exceptions |

The `verify-stepcapture` skill (`.agents/skills/`, linked from `.claude/skills/`) is how a change is shown to work: the behavior, from the headless flow to the user's Brave. A pull request is proven by its author, who leaves a proof sheet in its description (`author.md` there), then by one re-tester, an agent other than the author, who replays the sheet through every round and merges (`retest.md`); how deep each goes follows the most sensitive thing the diff touches, and `checklist.md` lists, by a trigger read from the diff, what a change of that kind can break. Its `bench.md` is how a change is compared with main with `bun run bench`. The re-tester also reads the code as a reviewer (`review.md` there), and after a feature merges, an agent that did not write it simplifies it with the feature kept (`refine.md` there).

## What every change keeps

- `bun run build` writes `dist/`, the unpacked folder a browser loads and the one handed to testers. Source is `src/`; `dist/` is never edited. The build output stays readable, never minified: whoever installs it may read what it loads.
- The runtime sends nothing over the network. The README and `docs/install.md` promise it to whoever installs the extension, and `connect-src 'none'` enforces it for the popup and the service worker only; the content script runs under the page's policy, so that promise rests on its code. The build refuses an output that holds a network call (`FORBIDDEN` in `scripts/build.ts`): a runtime dependency must pass it.
- The MV3 CSP forbids `eval` and `new Function`. zod, the one runtime dependency, runs `jitless` (`src/zod.ts`, which every schema imports `z` from); the proof is the end-to-end check that the service worker logs no CSP refusal.
- zod stays out of the content script, which runs in every frame of every page: no module it imports reaches `src/zod.ts`, it takes only types from the schema modules (`import type`) and asks through `src/ask.ts`, and the service worker alone parses (`RequestSchema`, `SessionSchema`). The build refuses a `content.js` that holds a module of `node_modules/` or `src/zod.ts` (`KEPT_FROM_PAGES` in `scripts/build.ts`).
- What the tester asks to mask does not come out, in the export, the popup or an element card. `docs/masking.md`, with its "What stays visible", and `docs/limits.md` say what is masked and what stays visible, for whoever installs the extension: they change with the code. How it is done is in `masking.md` and `screenshot-covers.md`.
- A change to what `dist/` holds adds a fragment under `release-notes.d/` for testers, and leaves `VERSION` in `src/manifest.ts` to the release, which merging to `main` publishes (`release.md`).
- `src/manifest.ts` is the manifest. Its `key` fixes the ID `dfbdjffmipjbpnkljiabijmhmclgmdjn`, on which the user's toolbar pin and shortcuts depend.
- The code is the context the next agent works from, and what it finds it copies. A check is never weakened, skipped or re-baselined to pass (`checks.md`): a part that could pass only that way stays unshipped, and goes in `IMPOSSIBLE.md` with its cause.

## Types

- `src/export/session.ts` holds the recording as stored and as exported, as zod schemas the types come from: its field names and values are the `steps.json` format agents read. Tighten a schema there; change a field only as an export format change, with `docs/steps-format.md` and `bun run replay` (`scripts/replay.ts`), which reads it. A schema drops the keys it does not name, so a field missing there never reaches storage.
- `src/messages.ts` holds every request between popup, page and service worker with its reply. A new request starts in `RequestSchema` there: the service worker's `handle` then fails to compile until it answers it with the promised reply.
- `tsconfig.json` checks the runtime (`chrome`, DOM, no Bun); `tsconfig.tools.json` checks the unit tests, `e2e/`, `bench/` and `scripts/` (Bun).

## Commands

- `bun run check:fast`: typecheck, lint (with the rules that read types, on the runtime), format check, unused files and exports (`knip`), code written twice beyond its budget (`scripts/duplication.ts`), the docs against the tree (`scripts/docs-check.ts`), unit tests. Run it while iterating; `bun test src/FOLDER` runs one subject's unit tests.
- `bun run check`: `check:fast`, then the headless flow (`bun run test:e2e`, `scripts/e2e.ts`): every `e2e/*.e2e.ts`, several at a time (`jobs` in `scripts/e2e.ts`), on pages `e2e/kit.ts` serves on the loopback, reaching no other host. With enough jobs, it lasts about as long as its longest file; it ends on a total and answers by its exit code. `bun run test:e2e NAME…` runs those files only.
- The CI (`.github/workflows/check.yml`) runs `check:fast` and the build, the headless flow, and `verify:live` on a virtual X screen, on every pull request and on `main`; on a pull request, `release notes` too, and on `main`, the release. Green `types, lint, format, unit tests, build` and `headless flow` on a branch's head are the proof of those: read them, do not run them again to show it. The live job does not block (`continue-on-error`). `tests.md` says how to read it and what it leaves out.
- `bun run bench compare` records the trap pages with main's build and the working tree's, masked and not, and reports what differs; `bun run bench` alone lists its commands.
- `bun run release check-pr` compares the build of the branch with main's and says whether it needs a fragment; `bun run release prepare --out DIR` makes the release as the CI would, without tagging or pushing.
- `bun run verify:live` presses the shortcuts with native keys in a shown Chromium; `bun run verify:site` records on two third-party pages. Both print `ok` or `FAIL` lines and answer by their exit code. `tests.md` says how they run.

## Cloud sessions

A Claude Code cloud session on this repository runs in the `stepcapture` environment, whose setup script is `scripts/cloud-setup.sh`. The environment keeps its own copy: a change to that file is proposed to the environment too, and reaches new sessions once the environment is built again.

- There, `bun install --frozen-lockfile && bun run check` and `bun run verify:live` (on the X seat) pass with no other preparation. The script installs `bsdtar` and links the Chromium revision the pinned Playwright looks for to the one build the image holds (the image sets `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD`). After a Playwright bump, run the script again in the session, from the directory above the checkout: `(cd .. && bash stepcapture/scripts/cloud-setup.sh)`. The build there is not the one Playwright pins; the CI runs the pinned one, and a check can pass in a session and fail on the CI. `bun run test:e2e` (so `bun run check`) and `bun run verify:live` print the browser they run on first, its version and its path.
- A session started in another environment lacks the link and `bsdtar`: say so, and run the script by hand rather than work around each failure.
- What a check needs is installed by the setup script. A session in Auto mode is refused `apt-get install`; `bun add` and `npm install` are not refused, and reach the package registries. A package added changes `package.json` and `bun.lock`, which the CI installs from: it goes in the change that needs it, a runtime one under `build.md`.
- `bun run check` and `bun run verify:live` need no network. The network is limited to the package registries and to the third-party pages the `verify-stepcapture` skill lists; another page needs its host added to the environment, by its owner's approval.
- Not there: Brave, Edge, Windows, `agentws`. The skill's steps in Brave stay with the user and are reported as left to them.

## Keeping these instructions true

This file, the rules and the skill are loaded into sessions on the repository, and what they say is acted on without being checked again. Whoever changes the code keeps them true in the same change, without being asked; so with `README.md` and `docs/`.

- A sentence the change makes false is corrected or removed: a command, a file name, a limit that no longer holds.
- What the code does not show and an agent needs is added, as a fact of the product or its tools in the present tense: a browser limit, a command the environment refuses, a check that fails for another reason than the code, and the constraint each sets.
- The text speaks of the product as it is. Its past is git's history, its future the issues: no account of how something was found, tried or broken.
- What the code or a test already says stays out, and so does the state of the work.
- In the agent instructions (this file, `CLAUDE.md`, `.claude/rules/`, `.agents/skills/`), no duration, version number, date, pull request or issue number: they go stale and tell an agent nothing it can act on. `README.md`, `docs/` and the release notes may carry them. A figure the code holds is named by its constant; a measured browser limit is stated as the limit, not as its measure. A version that gates an action stays (the browser the extension needs).
- A rule that concerns some files only goes in `.claude/rules/`, with the paths it applies to, and a line in the table above, rather than lengthen this file.
