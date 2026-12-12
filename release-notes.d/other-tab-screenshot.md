---
bump: patch
---

- A step's screenshot never shows another tab. When you go to another tab of the window while Stepcapture is still taking the screenshots of the last steps, those steps keep no screenshot and say why (`screenshot: none (the recorded tab was not the visible one)`), instead of an image of the other tab. A screenshot taken while you went to another tab and came straight back is taken again, of the recorded tab.
