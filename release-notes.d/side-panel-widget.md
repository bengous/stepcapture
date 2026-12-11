---
bump: minor
---

- Stepcapture opens in Chrome's side panel by default: the toolbar icon and `Alt+Shift+S` open it, and it stays open while you test. It lists the steps as they come under **Étant donné**, **Quand** and **Alors**, shows the last screenshot, and offers everything the popup does without closing; its buttons stay at the top however long the recording, and **Effacer**, at its foot, asks again before it clears. It takes its width from the page, so the screenshots are narrower while it is open: choose the widget to record the page at its full width. The extension asks for the `sidePanel` permission for it.
- A new setting, **Où suivre l'enregistrement**, chooses the side panel, the popup as before, or a widget on the page.
- The widget is a small card in the recorded page: drag it with the mouse or a finger anywhere, throw it, and it settles against the nearest edge or corner; fold it into a pill, open it again. It shows the last steps, points at an expected result, stops, exports and resumes. It keeps its place from page to page, its clicks and drags never become steps, and it is taken off the screen for each screenshot: no screenshot shows it, it blinks at each step instead.
