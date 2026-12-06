---
paths:
  - "src/screenshots/shots.ts"
  - "src/worker/background.ts"
  - "src/screenshots/canvas.ts"
---

# When a tab is captured

- A typed field becomes a step only once it is left, often by what changes the page. Its capture races that page change, so it starts the moment the step reaches the service worker, before any storage read and not when the step's turn comes (`handlePage` in `src/worker/background.ts`, `captureFor` in `src/screenshots/shots.ts`). Nothing is captured while the tester types.
- A capture never waits on the settings: the tab is captured as PNG at once, and `stored` (`src/screenshots/shots.ts`) encodes a JPEG afterwards when they ask for it, with the covers (`screenshot-covers.md`).
- Captures are spaced `SHOT_SPACING_MS` apart, within the rate Chrome allows `captureVisibleTab`: a fast run of steps gets screenshots that show a later state (`tests.md`).
