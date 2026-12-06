---
paths:
  - "src/fields.ts"
  - "src/visible.ts"
  - "src/repeats.ts"
  - "src/measure.ts"
  - "src/covers.ts"
  - "src/shots.ts"
  - "src/canvas.ts"
  - "e2e/shot-mask.e2e.ts"
---

# Covering masked values in screenshots

What is covered, and what stays visible, is the README's Data and Limits: change them with the code.

- A cover may be too large, never too small. A box cuts a cover only where it surely clips: an ancestor a positioned element escapes, an inline box, `display: contents`, the root and the body (whose overflow is the viewport's) do not (`src/visible.ts`). A field under a dialog is covered on top of the dialog: a dimmed backdrop lets it show through, and no measure tells an opaque cover from a translucent one.
- The capture is never delayed for the covers: the frames are measured as `captureVisibleTab` starts and again once it returns, and both are drawn, with the top frame's fields sent with a typed field's step (the page may change right after).
- `chrome.tabs.sendMessage` without `frameId` reaches every frame but returns the first answer only: the top frame answers, and a frame of another origin sends its report as a request of its own (`fields`).
- Nothing maps a frame element to its `frameId` within the permissions: `chrome.runtime.getFrameId` is absent from content scripts and extension pages in Chromium 158 (measured), and `webNavigation.getAllFrames` would be a new permission. A frame of another origin is placed by matching its viewport size to its parent's frame boxes (`src/covers.ts`); when that fails, the frame boxes are covered whole.
- The elements of a frame of the same origin, read from its parent, belong to another realm: `instanceof` fails on them; tell elements apart by `localName`.
- The recorder holds no zod: a report is parsed by the service worker (`FieldsReportSchema`).
