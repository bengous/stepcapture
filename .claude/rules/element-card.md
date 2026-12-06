---
paths:
  - "src/copy-card.ts"
  - "src/element-card.ts"
  - "src/card-region.ts"
  - "src/card-saved.ts"
  - "src/pointing.ts"
  - "e2e/copy-element.e2e.ts"
---

# The element card and the clipboard

- The element card is written to the clipboard by the content script, in the activation of the click that chose the element, with promises as `ClipboardItem` values while the service worker captures and crops: that is why no `clipboardWrite` permission is needed.
- Chromium refuses a clipboard write that comes more than about 5 s after the click (measured: accepted at 2 s, refused at 6 s): the write starts at once, and the text-only retry when there is no image comes within that window.
- A page that refuses the copy gets the card as two files, followed as the export is (`export-downloads.md`).
