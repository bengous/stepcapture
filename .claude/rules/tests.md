---
paths:
  - "e2e/**"
  - "src/**/*.test.ts"
  - "src/xpath/locate.ts"
  - "src/xpath/locators.ts"
---

# Tests, the headless flow and the live check

- A check that reads a step's image waits until the recording holds that step before acting again (`stepsReach` in `e2e/shot-mask.e2e.ts`): captures are spaced 600 ms apart, and Playwright, faster than a tester, outruns them, so the screenshot would show a later state.
- happy-dom has no XPath engine: XPath generation and ranking are pure and take a `locate` function (how many elements an XPath finds and where the step's element is among them), faked in unit tests; the real evaluation runs in Chromium (`src/xpath/locate.ts`). A third-party page's own candidates are checked by evaluating them on it while it is still the page they were counted on: `steps` in `e2e/site.ts` gives the recording as stored, mid-scenario.
- Playwright does not list the toolbar popup as a page. `e2e/kit.ts` opens it with `chrome.action.openPopup()` and drives it over its DevTools socket.
- A test never writes to the user's real `~/Downloads`. `e2e/kit.ts` gives the test profile its own downloads folder and its own XDG download folder, where Chromium stages each download; keep both, and the two checks of `e2e/extension.e2e.ts` that hold them.
- A Playwright connection (`launchPersistentContext`, `connectOverCDP`) takes over the browser's download behavior: files get random names or never complete. Read an export from a browser no Playwright client has touched, or from the test profile.
- A sign-in with a password known to have leaked (saucedemo's `secret_sauce`) opens Chromium's "change your password" dialog, depending on whether Google's check answers: in a headless browser no one closes it, and it takes every click and key from the page, which then hears nothing, nor does the recorder. `launch` in `e2e/kit.ts` turns that check off in the profile it writes (`password_manager_leak_detection`); a profile of your own must too. `bun run verify:site` holds it.
- The kit gives the browsers it launches a UTF-8 locale when the process has none (`utf8Locale` in `e2e/kit.ts`): under a container's `POSIX`, Chromium writes a download whose name is not ASCII under another name.
- A new `*.e2e.ts` runs in `bun run check` only once `test:e2e` in `package.json` names it.

## The live check

- Playwright cannot press a browser command: the shortcuts are checked by `bun run verify:live` (`e2e/live-check.ts`) with native keys, in a shown Chromium on a seat (`e2e/seat.ts`). It takes about thirty seconds, prints fifteen `ok` or `FAIL` lines and no total, and answers by its exit code.
- Where `agentws` is installed the seat is the agentws session (`--ozone-platform=wayland`, `agentws key`, `type`, `move`, `click`, the clipboard read with `wl-paste`); elsewhere it is a virtual X screen (`e2e/x-seat.ts`): `Xvfb` with no window manager, keys and pointer through the XTEST extension, the clipboard through the X selection, called with `bun:ffi` so that nothing is installed. `--seat agentws|x` chooses.
- The page's `prompt()` closes on a native click under the agentws Wayland session: `e2e/live-check.ts` answers it through Playwright's `dialog` event on both seats, and a video of the run says so.
- `bun run verify:site` records on two third-party pages with the extension loaded and says whether the session can (`e2e/site-check.ts`). It is the example to copy for another page: a file anywhere, the scratchpad included, that imports `record` from the checkout's `e2e/site.ts` by its absolute path and is run with `bun FILE.ts` after `bun run build`, since it loads `dist/`; `e2e/site.ts` says what the scenario is handed and what the folder it fills holds.
