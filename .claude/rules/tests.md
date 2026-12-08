---
paths:
  - ".github/**"
  - "e2e/**"
  - "scripts/e2e.ts"
  - "src/**/*.test.ts"
  - "src/xpath/locate.ts"
  - "src/xpath/locators.ts"
---

# Tests, the headless flow and the live check

- A check that reads a step's image waits until the recording holds that step before acting again (`stepsReach` in `e2e/shot-mask.e2e.ts`): captures are spaced `SHOT_SPACING_MS` apart (`src/screenshots/shots.ts`), and Playwright, faster than a tester, outruns them, so the screenshot would show a later state.
- The mask's rules for any input are properties (`src/mask/properties.test.ts`, `masking.md`): a seeded generator, no library, short enough for `check:fast`. A `test.failing` there is a known defect, and its turning red means it was fixed.
- happy-dom has no XPath engine: XPath generation and ranking are pure and take a `locate` function (how many elements an XPath finds and where the step's element is among them), faked in unit tests; the real evaluation runs in Chromium (`src/xpath/locate.ts`). A third-party page's own candidates are checked by evaluating them on it while it is still the page they were counted on: `steps` in `e2e/site.ts` gives the recording as stored, mid-scenario.
- Playwright does not list the toolbar popup as a page. `e2e/kit.ts` opens it with `chrome.action.openPopup()` and drives it over its DevTools socket.
- The popup fills its summary and its step list after it loads, from storage: a check reads them through `waitText` on what it expects (`#summary`, `#steps`), never once right after `open()`, which on the CI reads them empty.
- A test never writes to the user's real `~/Downloads`. `e2e/kit.ts` gives the test profile its own downloads folder and its own XDG download folder, where Chromium stages each download; keep both, and the two checks of `e2e/extension.e2e.ts` that hold them.
- A Playwright connection (`launchPersistentContext`, `connectOverCDP`) takes over the browser's download behavior: files get random names or never complete. Read an export from a browser no Playwright client has touched, or from the test profile.
- A sign-in with a password known to have leaked (saucedemo's `secret_sauce`) opens Chromium's "change your password" dialog, depending on whether Google's check answers: in a headless browser no one closes it, and it takes every click and key from the page, which then hears nothing, nor does the recorder. `launch` in `e2e/kit.ts` turns that check off in the profile it writes (`password_manager_leak_detection`); a profile of your own must too. `bun run verify:site` holds it.
- The kit gives the browsers it launches a UTF-8 locale when the process has none (`utf8Locale` in `e2e/kit.ts`): under a container's `POSIX`, Chromium writes a download whose name is not ASCII under another name.
- `scripts/e2e.ts` runs every `e2e/*.e2e.ts`, several at a time (`jobs`), each in its own process, the longest first (`SECONDS`); a new file needs no listing. The files mostly wait on their pages, so with enough jobs the run takes about the time of the longest file, not the sum: a file never shares a port, a profile or a downloads folder with another (the kit gives each launch its own). A file much longer than the others is run in parts, each taking its part as an argument, as `shot-widgets` does; `PARTS` in `scripts/e2e.ts` lists them.
- `copy-element` counts the notice's colour, `#1d2733`, in a screenshot to tell whether the notice shows: the kit's pages write their text in that same colour (`STYLE` in `e2e/kit.ts`).

## The live check

- Playwright cannot press a browser command: the shortcuts are checked by `bun run verify:live` (`e2e/live-check.ts`) with native keys, in a shown Chromium on a seat (`e2e/seat.ts`). It prints one `ok` or `FAIL` line per check and no total, and answers by its exit code.
- Where `agentws` is installed the seat is the agentws session (`--ozone-platform=wayland`, `agentws key`, `type`, `move`, `click`, the clipboard read with `wl-paste`); elsewhere it is a virtual X screen (`e2e/x-seat.ts`): `Xvfb` with no window manager, keys and pointer through the XTEST extension, the clipboard through the X selection, called with `bun:ffi` so that nothing is installed. `--seat agentws|x` chooses.
- Chromium on Linux takes the system's language, whatever `--lang` says: a shown browser opens its translation bubble over the kit's French pages, which takes the focus, and where Google's service answers (the CI) translates them mid-check, so labels change and locators find nothing. `launch` in `e2e/kit.ts` turns translation off in the profile it writes (`translate.enabled`); a profile of your own must too.
- Xvfb has no GPU: the X seat launches the browser with `--disable-gpu` (`e2e/x-seat.ts`). Without it, on the CI runner the window stays blank for seconds while the GPU process gives up, and until it is drawn the page hears no pointer, click or key.
- The live check reads the page's corner on the screen from a pointer move the page hears (`pageOrigin` in `e2e/live-check.ts`): it moves elsewhere first, since a move to where the pointer already is sends no event and Xvfb starts it at the screen's centre, tries again for a few seconds, and stops if the page never hears it, since every native click would then miss the page.
- The live check prints the browser, the page's corner, and the form page's focus, frames and the presses it heard, in every run; a locator that finds nothing prints the same. When the page is lost, it also prints the screen as a small JPEG in base64 between `SCREEN-BEGIN` and `SCREEN-END` (`dumpScreen` says how to decode it from a CI log). On a failure the CI uploads a video of the screen; a cloud session cannot download it (the proxy refuses the artifact storage host), a person reads it on the run's page.
- The page's `prompt()` closes on a native click under the agentws Wayland session: `e2e/live-check.ts` answers it through Playwright's `dialog` event on both seats, and a video of the run says so.
- `bun run verify:site` records on two third-party pages with the extension loaded and says whether the session can (`e2e/site-check.ts`). It is the example to copy for another page: a file anywhere, the scratchpad included, that imports `record` from the checkout's `e2e/site.ts` by its absolute path and is run with `bun FILE.ts` after `bun run build`, since it loads `dist/`; `e2e/site.ts` says what the scenario is handed and what the folder it fills holds.

## The CI

- `.github/workflows/check.yml`, on every pull request and every push to `main`, three jobs: `check:fast` and the build, the headless flow, `verify:live` on the X seat (not blocking). The release jobs that follow them are in `release.md`. `bsdtar`, `Xvfb` and the pinned Playwright's Chromium are installed there by the workflow; nothing needs a secret.
- Read a branch's status from a cloud session with `gh api repos/bengous/stepcapture/commits/SHA/check-runs` (name, `conclusion`), and a failed job's output with `gh api repos/bengous/stepcapture/actions/jobs/JOB_ID/logs`, `JOB_ID` being the check run's `id`; a failed run's jobs run again with `gh api -X POST repos/bengous/stepcapture/actions/runs/RUN_ID/rerun-failed-jobs`; `actions/permissions` and the workflow settings are refused by the session's proxy.
- What a green status proves: the code types, lints and is formatted, the unit tests pass, the build refuses no network call, every headless check passes, on that commit; the live job's green is one run of it, its red no verdict (below). What it does not: a recording on a third-party page (`.github/workflows/sites.yml` runs `verify:site` on a schedule and on a pull request that changes the site check, apart from the others, since those pages change without notice), that a new check goes red without its fix, how the export reads, and anything in the user's browser. Those stay the author's and the re-tester's, as the `verify-stepcapture` skill says.
- The live job runs with `continue-on-error`: it does not block a merge. Its green is one run, on the CI's Chromium, of an export no one opens (a session cannot download what the CI keeps): the `verify-stepcapture` skill asks for a run of your own, whose export is read. Its red is read from its output.
- A check that fails on the CI and passes in a session is not retried until green: report it to the user with its output.
