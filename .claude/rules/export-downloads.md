---
paths:
  - "src/export/export.ts"
  - "src/export/zip.ts"
  - "src/screenshots/png.ts"
  - "src/export/downloads.ts"
  - "src/card/card-files.ts"
  - "src/export/settle-downloads.ts"
  - "src/worker/storage.ts"
  - "src/worker/background.ts"
  - "src/worker/delete-step.ts"
  - "e2e/delete-step.e2e.ts"
  - "src/pages/popup.ts"
  - "e2e/export.e2e.ts"
  - "e2e/download-prompt.ts"
  - "e2e/disk-folder.e2e.ts"
  - "src/settings/disk-folder.ts"
  - "src/pages/export-line.ts"
  - "src/pages/options.ts"
---

# The export and the downloads

- The export is one zip (`src/export/zip.ts`), handed to `chrome.downloads` as a data URL: a service worker has no `URL.createObjectURL`, and V8's maximum string length caps the zip's size (measured): a recording past it gets no URL. A download of an extension URL never reaches the service worker's `fetch` handler (it fails `NETWORK_FAILED`), so no URL other than a data URL serves the zip without a new permission.
- The browser takes a data URL's download in a time that grows faster than its size: past the images' own work, the weight of the zip is what a long export waits on. The screenshots are stored as they are (PNG and JPEG are compressed already); the text entries are deflated (`deflate` on a `ZipEntry`), `steps.html` above all, which holds the screenshots again in base64. `scripts/read-zip.ts` reads stored and deflated entries, as every unzip tool does.
- A browser set to ask where to save each file (`PromptForDownloadLocation`) ignores `saveAs: false`, so every download may wait on a dialog longer than the worker lives: the export and the card files are followed in storage (`export`, `cards`) and settled from `chrome.downloads.onChanged` (`src/export/settle-downloads.ts`), which wakes the worker. The popup and the page say what the browser reports, never what was asked. `e2e/download-prompt.ts` measures it with real dialogs; its `--headed` mode has the dialogs answered by hand.
- `serial` (`src/worker/storage.ts`) puts the worker's operations in turn but undoes nothing: one refused midway keeps what it already wrote. So each writes in the order that leaves storage whole at every write, every screenshot `session` names still stored, since the export fails on a missing one: a screenshot is stored before the step that names it and removed when that step is not kept (`addStep` in `src/worker/background.ts`), and a deleted step leaves `session` before its screenshot leaves storage (`src/worker/delete-step.ts`). A screenshot storage refuses to remove, or that a worker stopped in between did not get to remove, is named by no step, never exported, and goes with the others when the recording is cleared or replaced (`removeShots`); a deletion whose removal is refused answers with what the tester is told (`delete` in `src/messages.ts`). `e2e/delete-step.e2e.ts` refuses each write of a deletion in turn.
- A deletion names its step by when it was recorded and by its screenshot, never by its rank: a list drawn before an earlier deletion was stored, in the same view or another, ranks the steps after it one off, and a step no longer there is deleted already, silently. `e2e/delete-step.e2e.ts` holds one deletion to click twice on the same list.
- An export holds `serial` while its zip builds, seconds for a long recording, and stores `export` as `"preparing"`, then as how many of its images are ready (`{ images, of }`, which the popup shows): what the popup asks as it opens must not wait on `serial` (`endIfTabGone` reads a stopped recording outside it), or a popup opened meanwhile shows nothing until the build ends.
- A folder chosen on disk is a `FileSystemDirectoryHandle` kept in the extension's IndexedDB (`src/settings/disk-folder.ts`), shared by the settings page, the popup and the service worker; the service worker writes the zip with it. Its access reads `granted` only while a tab of the extension (the settings page) is open and `prompt` once it is closed, browser restart or not; only a page with a click can ask it back (`requestPermission`): the popup asks on every **Valider et exporter**, before sending `export`, and an export started by a script's click goes under Downloads. `getFileHandle` with `create` writes an empty file before any byte: `writeInFolder` removes it when the write fails, and only when it created it. A write without access, or into a folder gone, falls back to a download with `unreachable` in the export state: no export is dropped.
- The folder dialog is native: Playwright's file chooser interception (any `filechooser` listener) makes `showDirectoryPicker` fail with `AbortError`, and a headless browser shows none. `e2e/disk-folder.e2e.ts` puts a handle on a folder of the extension's private file system (`navigator.storage.getDirectory()`), whose access is always granted, where the settings page keeps the chosen one. In a shown Chromium on the X seat the dialog is GTK's: typing a path that starts with `/` opens its location field and Return picks the folder; Chromium's "Allow this site to edit files?" bubble that follows has its focus on "Don't Allow", so Tab then Return allows.
- Each step's framed copy is drawn by the service worker at export (`imagesOf` in `src/export/export.ts`), one image at a time as the screenshots are read: filtering and `CompressionStream` run on the worker's own thread and decoding overlaps them little, so drawing several at once saves little (measured) and holds several screens in memory. `CompressionStream` takes markedly longer on data fed in a blob's small chunks than written in one (`deflated` in `src/export/zip.ts`). The framed image stays bytes until the report embeds it (`dataUrl` of a `Shot`): its base64 is made only then. A PNG one is written by `src/screenshots/png.ts` (each row's filter chosen as libpng does, no alpha channel on an opaque image), near the weight of the screenshot: Chromium's canvas encoder (`convertToBlob`) writes the same pixels markedly heavier. `png.ts` costs extra time per screen, which is why the canvas still encodes what a step waits on: its JPEG, its covers, a card's image. A JPEG framed copy is encoded again from the step's JPEG, at the same `JPEG_QUALITY` (`src/screenshots/canvas.ts`). `exportMismatch` in `e2e/kit.ts` checks that the zip holds each step's screenshot then its framed copy, as `steps.json` names them (`shot`, `framedShot`).
