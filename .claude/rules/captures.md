---
paths:
  - "src/screenshots/shots.ts"
  - "src/screenshots/turns.ts"
  - "src/worker/background.ts"
  - "src/screenshots/canvas.ts"
---

# When a tab is captured

- A typed field becomes a step only once it is left, often by what changes the page. Its capture races that page change, so it starts the moment the step reaches the service worker, before any storage read and not when the step's turn comes (`handlePage` in `src/worker/background.ts`, `captureFor` in `src/screenshots/shots.ts`). Nothing is captured while the tester types.
- A capture made while the page is in a view transition is taken again as soon as it ends, or not kept when the page moved on meanwhile (`pastTransitions` in `src/screenshots/shots.ts`, `screenshot-covers.md`): the first image shows a snapshot of the old view no measure places. One capture taken as it ends serves every step that saw the transition, ahead of the captures asked for after them. A typed field's own capture still starts at once, so its step's fields, sent before the page changes, are covered on the image taken again.
- A capture never waits on the settings: the tab is captured as PNG at once, and `stored` (`src/screenshots/shots.ts`) encodes a JPEG afterwards when they ask for it, with the covers (`screenshot-covers.md`).
- A capture in a tab that shows the widget waits until the page has drawn without it (`widgetOff`, `widget.md`), and fails rather than show it.
- Captures are spaced `SHOT_SPACING_MS` apart, within the rate Chrome allows `captureVisibleTab`, and served by when they were asked for (`turnsSpaced` in `src/screenshots/turns.ts`): a fast run of steps gets screenshots that show a later state (`tests.md`).
