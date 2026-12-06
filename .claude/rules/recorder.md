---
paths:
  - "src/recorder/content.ts"
  - "src/recorder/listen.ts"
  - "src/recorder/typed.ts"
  - "src/recorder/key-choice.ts"
  - "src/screenshots/scrolled.ts"
  - "src/recorder/frame-address.ts"
  - "src/screenshots/frame-memory.ts"
  - "src/mask/mask.ts"
  - "src/manifest.ts"
  - "e2e/blank-frames.e2e.ts"
---

# The recorder in every frame

- The content script also runs in a frame with no address of its own (`about:blank`, `srcdoc`, `data:`, `blob:`) that a page it runs on made (`match_origin_as_fallback` in `src/manifest.ts`): TinyMCE's classic mode and CKEditor 4 type in such a frame.
- A page's `document.open()` erases every listener of its window, the content script's too: CKEditor 4 creates its editing frame as `about:blank`, where the recorder starts, then rewrites it so. A window listener of the recorder goes through `listen` (`src/recorder/listen.ts`), which adds it again when the document is rewritten; `globalThis.addEventListener` alone goes deaf there.
- A frame sandboxed without `allow-same-origin` is of an opaque origin: reading `parent.location` there throws a `SecurityError`. `pageAddress` (`src/recorder/frame-address.ts`) climbs from an `about:` frame to the page that made it only while the parent can be read, and cuts a `data:` address to its media type, since the address is the frame's content.
- Recorders of same-origin frames share the extension's isolated world, so one reads another's globals through its `window`: `shareRemembered` publishes a frame's remembered values under `stepcaptureRemembered`, and `rememberedAround` (`src/screenshots/frame-memory.ts`) reads those of every readable frame from the outermost readable parent down, 8 deep, which `maskingAlso` adds to the values `hiddenNow` masks in the text, and `fieldsReport` searches for in the screenshots: one set of values for both.
- An empty content script already costs about 1.2 ms and 0.17 MB per frame (100 `about:blank` frames, cloud Chromium); the recorder adds about 1.3 ms and 0.06 MB. Deferring the recorder to the first pointer or key event saved 1 ms per frame but loses that first event's step, since the recording state comes back from the service worker asynchronously.
