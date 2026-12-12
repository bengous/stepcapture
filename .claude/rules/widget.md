---
paths:
  - "src/widget/**"
  - "src/worker/widget.ts"
  - "src/worker/surface.ts"
  - "src/pages/step-list.ts"
  - "src/pages/popup.ts"
  - "src/pages/held-press.ts"
  - "src/pages/held-list.ts"
  - "src/pages/step-line.ts"
  - "src/worker/step-lost.ts"
  - "src/recorder/expect-card.ts"
  - "src/recorder/in-page.ts"
  - "src/recorder/page-events.ts"
  - "e2e/widget*.ts"
  - "e2e/step-lost.e2e.ts"
  - "e2e/expect-card*.e2e.ts"
---

# Where the recording shows: side panel, popup, widget

`docs/recording.md` ("Where the recording shows") says what each place does for the tester; these are the constraints it rests on.

## The side panel and the icon

- The side panel is the popup's own page, `popup.html?surface=panel` (Chrome takes a query in `side_panel.default_path`): `src/pages/popup.ts` reads it, marks `<body data-surface="panel">` for `popup.css`, groups the steps by phase, shows the last screenshot and never closes itself. A feature of the popup reaches the panel with no other change; a difference between them reads that flag.
- The list of steps is drawn anew with each change of the recording, and Chromium sends no click once the element pressed is gone: a list that changes while the tester holds it down, with the main button or with Space on a button (Space clicks on its release, Enter on its press), is drawn after the release and its click, or `PRESS_DRAW_WAIT_MS` after the first change held when the page never hears the release (`PressHold` in `src/pages/held-press.ts`, which knows no DOM; `heldList` in `src/pages/held-list.ts` feeds it the list's events). A redraw asked between the release and its click replaces the one kept. `e2e/delete-step.e2e.ts` holds a step's `×` down, with the mouse and with Space, while a step arrives, with the side panel in a window of its own: opened as a tab, it would be the active tab, whose steps get no screenshot.
- The panel draws the phases the report guesses for a recording nobody edited (`phasesOf` and `isArrival` in `src/html-report/phases.ts`, the words of `phaseWords`): one guess for both. The panel stores none; the phase a person chooses lives in the report's story.
- The toolbar icon and `_execute_action` open the side panel only while the action has no popup: `applySurface` (`src/worker/surface.ts`) sets both `setPanelBehavior` and `setPopup`, at load and at each change of the settings. Chrome opens a side panel only on a user gesture; the extension cannot choose its side, width or pin, which are Chrome's.

## What all three say

- They say the recording's state in the same words, `stateLine` in `src/pages/step-line.ts`.
- A step the browser refused to store is said by the side panel, the popup and the widget as long as the icon's `!` stands, in one sentence, `lostWarning` (`src/worker/step-lost.ts`). The worker keeps its reason under `stepLost` in `chrome.storage.local`, and in its own memory when the storage refuses even that: the popup and the panel ask `step-lost` as they open and again on each change of `stepLost`, and the widget's view carries it as `lost`.

## What the widget and the card share

- `src/recorder/in-page.ts` holds what the extension draws in a page shares, written once: the closed shadow root on a custom element under `<html>` (`closedHost`), styled by constructed stylesheets (a page's style-src policy refuses a `<style>` or a `<link>` from the content script, not `adoptedStyleSheets`), the shared look first; the host's own style set with `!important`, since the page's CSS reaches the host (`hostStyle`); and the guard (`guardEvents`).
- The guard is one capture listener on `window` for every host the recorder draws, which tries the hosts in the order they were guarded and lets the first the event is on stop it; it is registered through `listen` before the recorder's own listeners and so before the page's listeners registered after the content script, for every type of event an element can be the target of (`pageEventTypes` in `src/recorder/page-events.ts`: the `on…` handlers of an element's prototype, and the types with none, such as `textInput`, which carries each character typed). It stops every event whose path holds a host, and the `selectionchange` the browser sends to the document as a field of the host is typed in, and hands only trusted ones on: a page finds the host by its tag and can dispatch events at it. A window's own types are left out: a listener of `unload` is refused by many pages' permissions policy and keeps a page out of the back-forward cache. A closed root hides its inner target from `window` listeners: `clicked` finds it with the root's `elementFromPoint`, or its `activeElement` for a click a key sent.
- `afterPaint` (`src/recorder/page-events.ts`) resolves after two animation frames, once the page has been shown as it now is: the widget before a capture, the card before its step, the element card before its image wait on it.

## The widget

- It is drawn in the top frame only, which the worker alone decides: it sends `widget` and `capturing` to frame 0 and answers `status` with a widget for that frame only (`widgetFor` in `src/worker/widget.ts`), and the content script does not check again. Chromium fires `chrome.tabs.onZoomChange` as a tab loads a page, zoomed or not, and the worker sends the widget again on it: a page that opens gets the widget from its `status` answer and again a moment later, and no check can tell the first path is lost (`IMPOSSIBLE.md`). It lives in a closed host (`src/widget/dom.ts`); a `MutationObserver` (`keeper`) puts the host back when the page removes it, from a timer and `PUT_BACK_TRIES` times at most until the worker sends the widget again: put back in its callback, it meets a page's own observer that removes it, both forever in the same microtask checkpoint, and the tab freezes.
- Nothing the tester does on it reaches the page or the recorder, and nothing the page does reaches it (`guardEvents`, which hands the tester's events to `handle` in `src/widget/widget.ts`). The moves and the release of a press that began on the page are the page's, even over the widget (`ofPagePress`): a page that follows a drag on `document` would otherwise never hear its end.
- No screenshot shows it. Before each `captureVisibleTab`, `widgetOff` (`src/widget/out-of-shot.ts`) asks the recorded tab's top frame to hide it and waits for its answer, which comes once the page has drawn without it; past `WIDGET_OFF_WAIT_MS` the capture fails rather than show it. As a page replaces another, the screen still shows the old one, its widget included, until the new one is drawn, and for a moment no recorder answers: the worker asks again while none does, up to `NO_ANSWER_WAIT_MS` (a tab that never answers has no recorder, and no widget); the page answers only once drawn, even with its widget already off; and each answer names its document, so that a capture whose widget comes back in another document than the one that took it off is taken again (`capture` in `src/screenshots/shots.ts`), and its step gets none when the second fails too. The page brings it back by itself after `CAPTURE_SAFETY_MS`, longer than the worker waits, if the worker never says the capture is over. The worker asks only the tab it has sent the widget to (`widgetShownIn`), so a capture where the widget is not chosen waits on nothing. While pointing at an element it is hidden too: `src/recorder/pointing.ts` says so as pointing starts and ends.
- The content script stays zod-free: the widget takes only types from `src/messages.ts`, its actions from `src/widget/actions.ts`, and asks through `src/ask.ts`. The worker sends it a `WidgetView` (`src/widget/view.ts`) whenever the session, the export, the settings or the recording it was dismissed for change (`widgetPlace` changes as it is dragged, and is read at the next page), and honours its requests (`widget`, `widget-place`) only from the top frame of the recorded tab while the settings choose the widget (`fromWidget` in `src/worker/widget.ts`).
- A click on it leaves the keyboard in the page's field: Terminer pressed while a field is typed in ends the recording with that field's step, which the page writes before the recording ends (`settle`, in `recorder.md`).
- The worker reads the view it sends again after every change (`push` in `src/worker/widget.ts`), a moment after: a reading that a later one started after is dropped, so an older view never comes last.
- The widget is drawn anew with each view (`draw` in `src/widget/widget.ts`), and Chromium sends no click once the element pressed is gone: a view that arrives while the tester holds the main button down on the widget is drawn after the release and its click (`held`), or `PRESS_DRAW_WAIT_MS` after the first such view when the page never hears the release (let go in another tab): a press that ends within it keeps its click. A widget taken off and shown again drops the press. A key that presses a focused button (Space, Enter) is not held. The popup's and the side panel's buttons stand in the page's HTML and are never drawn again; the side panel's list of steps is, with each step's delete button.
- Its place is kept as fractions of the room the viewport leaves it (`src/widget/snap.ts`), so it lands at the same edge whatever the window's size.
- It keeps its size on the screen at any browser zoom: the worker sends the tab's zoom (`chrome.tabs.getZoom`, again on `onZoomChange`) and the host's CSS `zoom` undoes it. Inside the host every length is the widget's own, the page's larger by that zoom: what it measures (`size`) and where it moves (`moveTo`, `at`) are converted at that edge, and the drag and the snap work in the page's pixels.

## The card that asks an expected result

- Once the element of **Pointer un résultat attendu** is clicked, the top frame draws a card under it (`askExpected` in `src/recorder/expect-card.ts`), in a closed host with the widget's guard. What the step says of the element (`taken` in `src/recorder/taken.ts`: its description, its mark for the frame at capture, the page) is read then, not at Enter: the page goes on while the tester writes and may redraw or remove the element.
- The card opens as a modal `<dialog>` of its own: the top layer puts it above a modal dialog of the page, whose content a card in the page would sit under, inert; and it makes the rest of the page inert, so that a page's script that calls `focus()` on its own field cannot take the keyboard. Tab and Shift+Tab go round the card. Opening a modal dialog closes the page's open `popover="auto"` (a menu), in its open shadow roots too: when one is open and no modal is, the card is a `popover="manual"` instead, which leaves it open, and which leaves the page able to take the focus.
- While the card is open, a focus the page takes (a modal of its own opened meanwhile, which goes above the card and makes it inert; a script's `focus()` beside a popover card) and a key that reaches the page bring the card back on top of the top layer and into the keyboard (`takeBack`). Such a key is stopped before the page hears it, and its character follows the focus into the field; a key event the page makes is the page's. When it cannot (the page took the card out), the card closes and the page's notice says the expected result is not added: the tester never types into the page under a card that looks alive. It holds no `<form>`, whose implicit submission would navigate the page, and Enter while an input method composes is the input method's.
- A click on its backdrop cancels, except within `OPENING_MS` of opening, the second click of a double click on the element; a press outside its field leaves the keyboard in the field. It follows the element as the page scrolls or the window changes size.
- The card is taken out of the page, then `afterPaint`, before the step is sent: its screenshot is taken after the page has drawn without it.
- It is cancelled when the page navigates (the Navigation API's `navigate`), when another pointing starts, when the recording ends, and by `unpick`: Esc in the side panel, which keeps the keyboard until the page is clicked, sends it through the worker to the recorded tab.
