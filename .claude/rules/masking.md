---
paths:
  - "src/mask.ts"
  - "src/describe.ts"
  - "src/element.ts"
  - "src/content.ts"
  - "src/copy-card.ts"
  - "src/shown-text.ts"
  - "src/context.ts"
  - "src/list.ts"
  - "src/table.ts"
  - "src/around.ts"
  - "src/locators.ts"
---

# Masking what a step reads from the page

- A typed or chosen value is masked where the page repeats it through one choke point: every text a step takes from the page goes through `quoted` (`src/describe.ts`), which masks the values `rememberValue` kept while `hidingRepeats` runs (`targetOf`, the step's and the card's page title). A new text read from the page goes through `quoted` before any `cut` or `slice`, or a cut can leave a part of a value. Attributes go through `shownEchoes`, the DOM block's texts through `maskRepeats`, and `targetOf` drops an XPath candidate that holds `••••` or a remembered value before ranking; the absolute path, which holds no text, stays a candidate.
- Text that is a value (`isValueText` in `src/mask.ts`: a text area, an editable element, a native select, a `combobox` or an `option` built from other elements) is masked as a whole with the mask option, the options around a chosen one included: one masked option among clear ones would name the choice by elimination.
- An exception thrown while a step is built in the content script drops the step without a word: the recording simply misses it. A `RegExp` with the `u` flag refuses an escaped character that needs none (`\-` outside a class) and throws; a run on a third-party page that counts its steps catches such a loss, a check that only greps for secrets does not.
- MUI's select opens on the press: Playwright's `click()` on it, as a tester's, ends with the click on `body` (`clickedOf` in `src/content.ts`). The demo of it is the "Priorité" select of `e2e/material-app.ts`.
