---
paths:
  - "src/screenshots/shots.ts"
  - "src/screenshots/turns.ts"
  - "src/worker/background.ts"
  - "src/screenshots/canvas.ts"
  - "src/screenshots/highlight.ts"
  - "src/screenshots/highlight-page.ts"
---

# When a tab is captured

- A typed field becomes a step only once it is left, often by what changes the page. Its capture races that page change, so it starts the moment the step reaches the service worker, before any storage read and not when the step's turn comes (`handlePage` in `src/worker/background.ts`, `captureFor` in `src/screenshots/shots.ts`). Nothing is captured while the tester types.
- A capture made while the page is in a view transition is taken again as soon as it ends, or not kept when the page moved on meanwhile (`pastTransitions` in `src/screenshots/shots.ts`, `screenshot-covers.md`): the first image shows a snapshot of the old view no measure places. One capture taken as it ends serves every step that saw the transition, ahead of the captures asked for after them. A typed field's own capture still starts at once, so its step's fields, sent before the page changes, are covered on the image taken again.
- A capture never waits on the settings: the tab is captured as PNG at once, and `stored` (`src/screenshots/shots.ts`) encodes a JPEG afterwards when they ask for it, with the covers (`screenshot-covers.md`).
- A capture in a tab that shows the widget waits until the page has drawn without it (`widgetOff`, `widget.md`), and fails rather than show it.
- Captures are spaced `SHOT_SPACING_MS` apart, within the rate Chrome allows `captureVisibleTab`, and served by when they were asked for (`turnsSpaced` in `src/screenshots/turns.ts`): a fast run of steps gets screenshots that show a later state (`tests.md`).
- A step's element is located as its screenshot is taken, never at the action: a click that scrolls the page, opens a dialog or removes its element would frame another place. The recorder keeps the element under a mark sent with the step (`markStep` in `src/screenshots/highlight-page.ts`, the click's point as a fraction of the element's box), and the capture asks the step's frame (`frameId`) where that element is (`whereIs`, asked by `askWhereIs`) while it asks the frames where their fields are (`measure`), bounded by `WHERE_IS_WAIT_MS`. A typed field's step also sends where its field is when it is left, used when its frame no longer answers. A box measured in a frame that cannot reach the top frame (another origin above it) is placed as that frame's fields are, by its viewport's size among the frame boxes (`placementsOf` in `src/screenshots/covers.ts`); `unplaced` when none or several match.
- A framework often replaces the clicked node by a new one right after the click (React redraws saucedemo's "Add to cart" as a "Remove" button, a sort select as a new select): the kept element is then disconnected at the capture. The recorder takes instead the element now drawn where it stood, moved by the page's scroll since, of the same tag and about the same box (`standIn` in `src/screenshots/highlight-page.ts`), and only a node the page added since the step (a `MutationObserver` notes them from each step until its capture asks where its element is, `WATCH_MS` at most, and they are read only when a node stands in the old place): a sibling that slid into the place of an element removed is not the step's. `e2e/highlight.e2e.ts` holds both cases.
- The stored screenshot never carries the frame: the framed copy is drawn at export from `highlight` (`highlightDrawing` in `src/screenshots/canvas.ts`), so that **Garder aussi chaque capture sans cadre** applies to a recording already made, and the screenshot as taken stays what the covers were checked on.
