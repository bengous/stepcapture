---
bump: patch
---

- When several steps happen while the page plays a view transition, they share the screenshot taken once it ends, and each now frames its own element on it. Before, they all showed the frame of the first one.
