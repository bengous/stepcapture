---
bump: minor
---

- `steps.html` is now a report the tester edits in the browser, with no extension: **Modifier** renames a step, reorders the steps (↑ ↓, Alt+↑ Alt+↓, dragging a step by its handle ⋮⋮ or a line of the index), sets a step aside and puts it back, adds part titles (or one per page visited with **Découper par page**), a comment on a step, a name and a summary for the scenario, and marks each step **Étant donné**, **Quand** or **Alors**, guessed from the recording and corrected in one click. **Annuler** and **Rétablir** (Ctrl+Z, Ctrl+Maj+Z) go back and forth.
- **Enregistrer** (Ctrl+S) writes the report as a new file, screenshots inside, that opens and edits again the same way; Chrome asks where the first time, then writes that same file. **Exporter** gives the edited `steps.md`, the edited `steps.json` (still read by `bun run replay`, with each step's phase, part, title and comment) or a PDF through the browser's print.
- A check is titled by the result the tester expected, the element checked under it; a typed or chosen value shows beside its step and in the index. The head says **Testé le…**, apart from the file's **Fichier enregistré à…**. A PDF printed while editing shows the page as it reads.
- The report runs one script, its own, allowed by its hash; its policy still refuses every request. The zip's own `steps.md` and `steps.json` stay the recording as it was.
- Known limit: two steps with the same screenshot carry it twice in the report.
