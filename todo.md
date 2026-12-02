# Stepcapture todo

## Settings page

An options page, as modern extensions have, opened from the popup and from `chrome://extensions`. First setting: where exports are saved.

- `chrome.downloads` only writes under the browser's download folder: the setting there is the subfolder, `stepcapture` today.
- A folder anywhere on disk needs the File System Access API (`showDirectoryPicker()` from the options page, handle kept in IndexedDB, permission asked again when the browser drops it). To check on Chrome, Edge and Brave before choosing.
- Next candidates for the same page: mask typed values by default, screenshot format and quality.
