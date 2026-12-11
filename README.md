# Stepcapture

A Chrome extension that records a manual browser test as steps an agent can read, and as a report a person can edit. You run the test by hand; each click, typed field and page load becomes a step with the element it acted on (role, accessible name, XPath candidates, the HTML around it) and a screenshot. One zip holds it all: `steps.md` and `steps.json` for the agent that writes the automated test, `steps.html` for people. Nothing leaves the machine.

![A tester records a purchase on a third-party shop with the side panel open, points at the cart's line to write the expected result, exports the zip, then opens steps.html, renames a step, titles a part, draws an arrow and a text on a screenshot, and ends on the steps.md an agent reads](docs/demo.gif)

## Install

1. Unzip the latest [release](https://github.com/bengous/stepcapture/releases)'s `stepcapture-<version>.zip` in a folder that stays in place, or build the folder yourself (`bun run build` writes `dist/`).
2. Open `chrome://extensions`, turn on developer mode, click **Load unpacked** and choose the folder.
3. Pin Stepcapture to the toolbar, then press `Alt+Shift+S` on the page where your test starts.

It needs Chrome 126 or later. Updating, the keys, what the folder holds and the permissions it asks for: [Install](docs/install.md).

## Features

- **Records** each click, typed field, option chosen, checkbox, form submission and page load as a step, with a screenshot.
- **Follows the recording** in Chrome's side panel, the popup, or a small widget you drag anywhere on the page.
- **Frames each step's element** in yellow on its screenshot.
- **Records checks**: `Alt+Shift+E`, click the element that proves the result, and write it in your own words.
- **Exports one zip**, under Downloads or into a folder you choose: `steps.md`, `steps.json`, `steps.html` and the screenshots.
- **Lets you edit the report** in any browser, with no extension: rename and reorder the steps, mark them Given / When / Then, title the parts, draw arrows, frames and text on a screenshot, save it, export it as PDF.
- **Copies one element** for a conversation with an agent: `Alt+Shift+F`, click, and its card is on the clipboard as text and image.
- **Masks typed values** if you ask it to (off by default); passwords are always masked.
- **Sends nothing over the network**: no request, no tracking, the export is a file you hand over.

## Documentation

- [Recording, the export and the element card](docs/recording.md): a test step by step, what becomes a step, where the recording shows, the settings.
- [The report](docs/report.md): `steps.html`, how it is edited, saved and exported.
- [What a step holds](docs/steps-format.md): every field of `steps.json`, the XPath kinds, the context of a step.
- [Install, and what the extension may do](docs/install.md): updating, the folder, the permissions, the network, the data.
- [Masking](docs/masking.md): what the mask covers and what stays visible.
- [Limits](docs/limits.md): what the recorder does not do, as measured.
- [The theme](docs/theme.md): the colours and the font of every screen.
- [Replay an export](docs/replay.md): a developer's check that an export finds its elements again.
- [Developing](docs/development.md): the checks, the end-to-end runs and the bench.
