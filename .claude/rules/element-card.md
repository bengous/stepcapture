---
paths:
  - "src/card/**"
  - "src/recorder/pointing.ts"
  - "e2e/copy-element.e2e.ts"
---

# The element card and the clipboard

- The element card is written to the clipboard by the content script, in the activation of the click that chose the element, with promises as `ClipboardItem` values while the service worker captures and crops: that is why no `clipboardWrite` permission is needed.
- Chromium refuses a clipboard write once the click's transient user activation has expired (measured): the write starts at once, and the text-only retry when there is no image comes within that window.
- A page that refuses the copy gets the card as two files, followed as the export is (`export-downloads.md`).
