---
bump: minor
---

- **Screenshots are masked too:** with **Masquer toutes les valeurs saisies**, every field that shows a value is covered by a grey box marked `••••` in each step's screenshot and in an element card's image, and so is the page's text that repeats a typed or chosen value, chips and custom selects included. Without the option, a password shown in clear is covered. The page itself is never changed.
- **Fewer values left in the text export:** with the mask, a value is also masked where the page shows it again (titles, table cells, the DOM block, the page title), in any case, accent or Unicode form; a choice in a select built from other elements (MUI, Angular Material) is masked like a native select's, with what names the option. A typed password no longer reaches the export through what a framework mirrors of it (Angular's `ng-reflect-model`, React's `value`), mask or not, nor once a "show password" button has turned the field into a text field.
- **Rich text editors are recorded:** typing in Lexical, ProseMirror, Quill, TinyMCE classic or CKEditor 4 becomes one fill step of the editor, its text a line per paragraph; an editor in a frame with no address of its own (`about:blank`, `srcdoc`) is recorded with the address of the page that made it. This needs no new permission.
- **Keyboard choices are recorded:** Enter or Space on an option of a custom select is a click on that option, preceded by the click that opened the list.
- **Clicks land on the right element:** a click on a small icon drawn in SVG is the click on the element around it, a click whose release lands away from its press is the pressed element's, and a step in a shadow root is placed under its own heading.
- **XPath candidates find a repeated element alone:** radio buttons and boxes by name and value, an element under its nearest anchored ancestor, other stable attributes, and as a last resort the element's rank among its matches; each candidate is checked to find the step's element. In `steps.json` this adds the strategies `attribute` and `rank`.

Not measured: Microsoft Edge and Windows (checked in Chromium on Linux).
