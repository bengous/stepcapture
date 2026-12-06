---
paths:
  - "src/content.ts"
  - "src/listen.ts"
  - "src/typed.ts"
  - "src/key-choice.ts"
  - "src/scrolled.ts"
  - "src/manifest.ts"
  - "e2e/blank-frames.e2e.ts"
---

# The recorder in every frame

- The content script also runs in a frame with no address of its own (`about:blank`, `srcdoc`, `data:`, `blob:`) that a page it runs on made (`match_origin_as_fallback` in `src/manifest.ts`): TinyMCE's classic mode and CKEditor 4 type in such a frame.
- A page's `document.open()` erases every listener of its window, the content script's too: CKEditor 4 creates its editing frame as `about:blank`, where the recorder starts, then rewrites it so. A window listener of the recorder goes through `listen` (`src/listen.ts`), which adds it again when the document is rewritten; `globalThis.addEventListener` alone goes deaf there.
