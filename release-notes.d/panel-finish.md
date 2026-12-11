---
bump: minor
---

- The expected result is written in a small card of the extension under the element pointed at, instead of the browser's window: `Entrée` adds it, `Échap` or a click outside cancels and adds no step. No screenshot shows it. It works on pages with a strict security policy, above the page's own dialogs, and on a page that takes the focus back: what is typed in it reaches nothing else.
- From the side panel, `Échap` now cancels **Pointer un résultat attendu**.
- A step that could not be recorded is now said in red in the side panel, the popup and the widget, not only by the `!` on the icon, for as long as that `!` stands.
- The side panel stays usable when narrow and short: the last screenshot shrinks, then hides, so the steps keep their room.
- The state reads **En cours · N étapes** or **Terminé · N étapes**.
- In the popup, the line that says the export is done stays visible without scrolling, however many steps.
