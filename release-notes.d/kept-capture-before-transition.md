---
bump: patch
---

- A field left by the click that sends its form, on a page that opens the next one with a view transition, keeps a screenshot of the form with the field framed. It used to get, depending on a few milliseconds, that image, the next page's without a frame, or no screenshot at all.
