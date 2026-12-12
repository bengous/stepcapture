---
bump: patch
---

- Deleting a step while the browser refuses to store the recording no longer breaks the export: the step stays with its screenshot, and the recording still exports. When only its screenshot cannot be removed, the step is deleted and the side panel or the popup says that the screenshot stays in the browser until the recording is cleared.
- The side panel's last screenshot is captioned with the number its step has after a deletion before it (it kept the old number).
- A step the browser could not store no longer leaves its screenshot in the browser's storage.
