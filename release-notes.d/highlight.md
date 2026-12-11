---
bump: minor
---

- Each step's element is framed in yellow on its screenshot: the export holds the screenshot as taken and a copy with the frame (`step-NN-framed.png`), and on a large element such as a canvas a ring shows where the click landed. The frame is drawn where the element was when the screenshot was taken, after any scroll the action set off; dashed when a dialog or another element covered it; absent, with one line in the report saying so, when the element was no longer on screen.
- `steps.html` draws the frame over each screenshot, with a switch at the top that hides every frame.
- New setting **Garder aussi chaque capture sans cadre** (on by default): off, the export holds only the framed image of each step, under the screenshot's name.
- `steps.json` gives each step `highlight` (where its element is on the screenshot, the click's point, whether it was seen, covered or gone) and `framedShot`; `steps.md` cites the framed image and says where the element is.
- While a long export builds, the popup counts the screenshots ready: `Préparation de l'export : image 12 sur 48…`.
Not measured: the frame of a step inside a frame of another origin, on a real site (checked on the test pages only).
