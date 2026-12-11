---
paths:
  - "src/settings/settings.ts"
  - "src/settings/defaults.ts"
  - "src/pages/options.ts"
  - "src/pages/popup.ts"
  - "src/worker/senders.ts"
  - "src/settings/folder.ts"
  - "src/settings/disk-folder.ts"
  - "src/pages/shortcuts.ts"
  - "e2e/settings.e2e.ts"
---

# Settings, and who may ask what

- The settings live in `chrome.storage.local` under `settings`, never `storage.sync` (the network promise). The folder chosen on disk is not one of them: a handle is not JSON, so it lives in the extension's IndexedDB (`export-downloads.md`), outside `SettingsSchema`. `src/settings/settings.ts` holds their schema and is the service worker's only reader; the popup and the options page hold no library, so they take the shape and defaults from `src/settings/defaults.ts` and the command names from `src/commands.ts`, and read and save through `getSettings` / `saveSettings`.
- A capture never waits on the settings (`captures.md`).
- Requests other than those a page's recorder sends (`isPageRequest` in `src/worker/senders.ts`) are answered only to the extension's own pages (`fromExtensionPage`). The widget's requests are page requests the worker honours only from the top frame of the recorded tab while the settings choose the widget (`widget.md`).
- `surface` decides what the toolbar icon opens: a change of it reaches the action at once (`src/worker/surface.ts`, `widget.md`).
