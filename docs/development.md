# Developing

For whoever changes Stepcapture. Back to the [README](../README.md).

`AGENTS.md` gives the layout, the commands and the checks. `bun run check` runs the typecheck, the lint, the format check, the unit tests and the headless end-to-end flow, which the CI also runs on every pull request (`.github/workflows/`); `bun run verify:live` presses the shortcuts with native keys in a shown Chromium; `bun run verify:site` records on two third-party pages, needs the network and stays outside `bun run check`; it does not read the screenshots, which are read by eye on a recording of one's own. `bun run bench` (`bench/`) records trap pages and third-party pages with main's build and a change's and reports what differs, before the change is merged; none of it reaches `dist/`. `bun run install:brave` builds `origin/main` into `~/.local/share/stepcapture`, which the maintainer's Brave loads at launch (`--load-extension`).
