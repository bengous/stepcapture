---
paths:
  - "src/settings.ts"
  - "src/defaults.ts"
  - "src/options.ts"
  - "src/popup.ts"
  - "src/senders.ts"
  - "src/folder.ts"
  - "src/shortcuts.ts"
  - "e2e/settings.e2e.ts"
---

# Settings, and who may ask what

- The settings live in `chrome.storage.local` under `settings`, never `storage.sync` (the network promise). `src/settings.ts` holds their schema and is the service worker's only reader; the popup and the options page hold no library, so they take the shape and defaults from `src/defaults.ts` and the command names from `src/commands.ts`, and read and save through `getSettings` / `saveSettings`.
- A capture never waits on the settings (`captures.md`).
- Requests other than those a page's recorder sends (`isPageRequest` in `src/senders.ts`) are answered only to the extension's own pages (`fromExtensionPage`).
