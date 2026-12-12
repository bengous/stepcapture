---
paths:
  - "src/recorder/content.ts"
  - "src/recorder/listen.ts"
  - "src/recorder/typed.ts"
  - "src/recorder/key-choice.ts"
  - "src/worker/run-command.ts"
  - "e2e/recording-end.e2e.ts"
  - "src/screenshots/scrolled.ts"
  - "src/recorder/frame-address.ts"
  - "src/screenshots/frame-memory.ts"
  - "src/screenshots/highlight-page.ts"
  - "src/mask/mask.ts"
  - "src/manifest.ts"
  - "e2e/blank-frames.e2e.ts"
---

# The recorder in every frame

- The content script also runs in a frame with no address of its own (`about:blank`, `srcdoc`, `data:`, `blob:`) that a page it runs on made (`match_origin_as_fallback` in `src/manifest.ts`): TinyMCE's classic mode and CKEditor 4 type in such a frame.
- A page's `document.open()` erases every listener of its window, the content script's too: CKEditor 4 creates its editing frame as `about:blank`, where the recorder starts, then rewrites it so. A window listener of the recorder goes through `listen` (`src/recorder/listen.ts`), which adds it again when the document is rewritten; `globalThis.addEventListener` alone goes deaf there.
- A frame sandboxed without `allow-same-origin` is of an opaque origin: reading `parent.location` there throws a `SecurityError`. `pageAddress` (`src/recorder/frame-address.ts`) climbs from an `about:` frame to the page that made it only while the parent can be read, and cuts a `data:` address to its media type, since the address is the frame's content.
- Recorders of same-origin frames share the extension's isolated world, so one reads another's globals through its `window`: `shareRemembered` publishes a frame's remembered values under `stepcaptureRemembered`, and `rememberedAround` (`src/screenshots/frame-memory.ts`) reads those of every readable frame from the outermost readable parent down, `MAX_DEPTH` deep, which `maskingAlso` adds to the values `hiddenNow` masks in the text, and `fieldsReport` searches for in the screenshots: one set of values for both.
- An empty content script already costs time and memory in every frame, and the recorder adds about as much time again and a fraction of that memory (`docs/limits.md` gives the measure, for whoever installs the extension). Deferring the recorder to the first pointer or key event saves part of its own time but loses that first event's step, since the recording state comes back from the service worker asynchronously.
- A `data:` or sandboxed frame is not a secure context: `crypto.randomUUID` is undefined there, `crypto.getRandomValues` is not. The recorder's code that runs in every frame uses the second (the step's mark in `src/screenshots/highlight-page.ts`).
- A field being typed in lives in its document until it is left or the next step starts, and the end of a recording does neither: the widget's Terminer leaves the keyboard in the field, and so does a headless page's when the popup or the panel is clicked. So `stop` first has the page write it as leaving it would (`settleTyping` in `src/worker/run-command.ts`): every frame of the recorded tab gets `settle`; the one with a field still typed in whose text differs from the one it had as it took the focus (`changedSinceFocus` in `src/recorder/typed.ts`, what a browser's `change` compares) sends its step under the recording's rules and answers once the worker handled it; the others stay silent. A frame left for another sent its field's `change` or `focusout` then, so at most one answers. The wait (`SETTLE_WAIT_MS` at most) runs outside the write lock, which that step needs to be stored. A frozen page's step, sent past the wait, comes before the page hears the end, and `stop` resolves only once every frame has heard it: the step finds the recording ended, never the next one.
- Each `state` (start, stop, resume, clear) drops what a gesture under way left in the document: the field typed in, whose text then counts as written so that the `change` the browser sends as it is left writes nothing, and a select a key opened. Typing outside a recording counts as written too: no recording gets a step of what was typed before it started, in its tab or another. A page's first question (`status`) is answered after a `state` heard meanwhile only by an older reading, since the worker stores a change before it tells the pages: the recorder then keeps the `state` (`stated`), whose recording and mask are the newer.
