---
paths:
  - "src/export/export.ts"
  - "src/export/zip.ts"
  - "src/export/downloads.ts"
  - "src/card/card-files.ts"
  - "src/export/settle-downloads.ts"
  - "src/worker/storage.ts"
  - "src/worker/background.ts"
  - "src/pages/popup.ts"
  - "e2e/export.e2e.ts"
  - "e2e/download-prompt.ts"
---

# The export and the downloads

- The export is one zip of stored entries (`src/export/zip.ts`), handed to `chrome.downloads` as a data URL: a service worker has no `URL.createObjectURL`, and a string caps the zip near 380 MiB (measured: 300 MB downloads, 500 MB gets no URL).
- A browser set to ask where to save each file (`PromptForDownloadLocation`) ignores `saveAs: false`, so every download may wait on a dialog longer than the worker lives: the export and the card files are followed in storage (`export`, `cards`) and settled from `chrome.downloads.onChanged` (`src/export/settle-downloads.ts`), which wakes the worker. The popup and the page say what the browser reports, never what was asked. `e2e/download-prompt.ts` measures it with real dialogs; its `--headed` mode, where the dialogs are answered by hand, was not tried on the X seat.
- An export holds `serial` while its zip builds, seconds for a long recording, and stores `export` as `"preparing"`: what the popup asks as it opens must not wait on `serial` (`endIfTabGone` reads a stopped recording outside it), or a popup opened meanwhile shows nothing until the build ends.
