---
paths:
  - "src/widget/**"
  - "src/worker/widget.ts"
  - "src/worker/surface.ts"
  - "src/pages/step-list.ts"
  - "e2e/widget*.ts"
---

# Where the recording shows: side panel, popup, widget

`docs/recording.md` ("Where the recording shows") says what each place does for the tester; these are the constraints it rests on.

## The side panel and the icon

- The side panel is the popup's own page, `popup.html?surface=panel` (Chrome takes a query in `side_panel.default_path`): `src/pages/popup.ts` reads it, marks `<body data-surface="panel">` for `popup.css`, groups the steps by phase, shows the last screenshot and never closes itself. A feature of the popup reaches the panel with no other change; a difference between them reads that flag.
- The panel draws the phases the report guesses for a recording nobody edited (`phasesOf` and `isArrival` in `src/html-report/phases.ts`, the words of `phaseWords`): one guess for both. The panel stores none; the phase a person chooses lives in the report's story.
- The toolbar icon and `_execute_action` open the side panel only while the action has no popup: `applySurface` (`src/worker/surface.ts`) sets both `setPanelBehavior` and `setPopup`, at load and at each change of the settings. Chrome opens a side panel only on a user gesture; the extension cannot choose its side, width or pin, which are Chrome's.

## The widget

- It is drawn in the top frame only, which the worker alone decides: it sends `widget` and `capturing` to frame 0 and answers `status` with a widget for that frame only (`widgetFor` in `src/worker/widget.ts`), and the content script does not check again. Chromium fires `chrome.tabs.onZoomChange` as a tab loads a page, zoomed or not, and the worker sends the widget again on it: a page that opens gets the widget from its `status` answer and again a moment later, and no check can tell the first path is lost (`IMPOSSIBLE.md`). It lives in a closed shadow root on a custom element under `<html>` (`src/widget/dom.ts`), styled by a constructed stylesheet: a page's style-src policy refuses a `<style>` or a `<link>` from the content script, not `adoptedStyleSheets`. The host's own style is set with `!important`, since the page's CSS reaches the host; a `MutationObserver` (`keeper`) puts the host back when the page removes it, from a timer and `PUT_BACK_TRIES` times at most until the worker sends the widget again: put back in its callback, it meets a page's own observer that removes it, both forever in the same microtask checkpoint, and the tab freezes.
- Nothing the tester does on it reaches the page or the recorder, and nothing the page does reaches it. Its guard (`guard` in `src/widget/widget.ts`) is a capture listener on `window`, registered through `listen` before the recorder's own listeners and so before the page's listeners registered after the content script, which stops every event whose path holds the host and acts on trusted ones only: a page finds the host by its tag and can dispatch events at it. The moves and the release of a press that began on the page are the page's, even over the widget (`ofPagePress`): a page that follows a drag on `document` would otherwise never hear its end. A closed root hides its inner target from `window` listeners: the guard finds it with the root's `elementFromPoint` or `activeElement`.
- No screenshot shows it. Before each `captureVisibleTab`, `widgetOff` (`src/widget/out-of-shot.ts`) asks the recorded tab's top frame to hide it and waits for its answer, which comes once the page has drawn without it; past `WIDGET_OFF_WAIT_MS` the capture fails rather than show it. The page brings it back by itself after `CAPTURE_SAFETY_MS`, longer than the worker waits, if the worker never says the capture is over. The worker asks only the tab it has sent the widget to (`widgetShownIn`), so a capture where the widget is not chosen waits on nothing. While pointing at an element it is hidden too: `src/recorder/pointing.ts` says so as pointing starts and ends.
- The content script stays zod-free: the widget takes only types from `src/messages.ts`, its actions from `src/widget/actions.ts`, and asks through `src/ask.ts`. The worker sends it a `WidgetView` (`src/widget/view.ts`) whenever the session, the export, the settings or the recording it was dismissed for change (`widgetPlace` changes as it is dragged, and is read at the next page), and honours its requests (`widget`, `widget-place`) only from the top frame of the recorded tab while the settings choose the widget (`fromWidget` in `src/worker/widget.ts`).
- Its place is kept as fractions of the room the viewport leaves it (`src/widget/snap.ts`), so it lands at the same edge whatever the window's size.
- It keeps its size on the screen at any browser zoom: the worker sends the tab's zoom (`chrome.tabs.getZoom`, again on `onZoomChange`) and the host's CSS `zoom` undoes it. Inside the host every length is the widget's own, the page's larger by that zoom: what it measures (`size`) and where it moves (`moveTo`, `at`) are converted at that edge, and the drag and the snap work in the page's pixels.
