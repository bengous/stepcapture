---
bump: minor
---

- The export holds `steps.html`, the scenario as a page that opens with a double click in any browser, straight from the zip: each step with what was done and on what, the expected result, the screenshot (a click enlarges it), and, folded, the locators and HTML for whoever automates it. It loads nothing from the network and shows what `steps.md` shows, masked values masked.
- Past 64 MiB of screenshots, `steps.html` shows the image files beside it instead of holding them, and says to open it from the extracted folder.

Not measured: Windows, Edge, Brave; `steps.html` opened from inside the zip in Windows' Explorer.
