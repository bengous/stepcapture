---
bump: patch
---

- A long recording exports faster and its zip is lighter, with the same files in it: on 48 steps at 2x, about a quarter less time with both images per step and a third less with the framed one only; the zip loses about a seventh of its weight with both images and a fifth with the framed one only. `steps.html`, `steps.md` and `steps.json` are compressed inside the zip, which every unzip tool reads; the screenshots are stored as before.
