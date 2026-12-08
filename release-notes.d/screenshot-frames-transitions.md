---
bump: patch
---

- With the mask option, a frame the page enlarges (CSS `zoom`, a transform) is covered whole as it is drawn: a value typed in it no longer shows beside a grey box drawn at its original size. A frame of another origin drawn at another size is covered whole.
- A frame scrolled out of its list right before a screenshot is covered where it stood too, as a field is.
- A screenshot taken while the page plays a view transition, which keeps the old view on screen over the next one, is taken again as soon as the transition ends: a value typed in the old view no longer shows in it. Past 3 seconds of transition, or when the page has moved on by then (another address, another transition), the step has no screenshot and says why.
