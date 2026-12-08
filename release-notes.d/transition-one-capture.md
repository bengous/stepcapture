---
bump: patch
---

- On a site that moves from one page to the next with a view transition, the steps whose screenshot fell during the transition (the field just left, the button that sent the form, the new page) now all get the screenshot taken as soon as it ends. Before, they were taken one after another, a second or more after it ended, and a tester who went on at once lost some of them (`screenshot: none (…the page was in a view transition, and moved on…)`).
