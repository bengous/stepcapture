---
paths:
  - "src/mask.ts"
  - "src/choice.ts"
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
  - "src/anchors.ts"
---

# Masking what a step reads from the page

- A typed or chosen value is masked where the page repeats it through one choke point: every text a step takes from the page goes through `quoted` (`src/describe.ts`), which masks the values `rememberValue` kept while `hidingRepeats` runs (`targetOf`, the step's and the card's page title). A new text read from the page goes through `quoted` before any `cut` or `slice`, or a cut can leave a part of a value. Attributes go through `shownEchoes`, the DOM block's texts through `maskRepeats`, and `targetOf` drops an XPath candidate that holds `••••` or a remembered value before ranking; the absolute path, which holds no text, stays a candidate. A candidate narrowed by its rank (`rankXPaths`) wraps one that passed that filter; a new kind of candidate takes its texts through `quoted` and its attribute values from `shownAttributesOf` or `shownEchoes`, passing over an element whose value shows `••••` for the next one (`anchorOf` in `src/anchors.ts`), and never a text inside an option (`src/around.ts`), so that the filter sees what is masked, and never reads an attribute that says a value (`UNSTABLE` in `src/locators.ts`).
- Inside an option built from other elements, with the mask, an attribute is kept only when it says a state or a place (`STATE_ATTRIBUTES`) or when every option of the list carries it, the same or with a number that is exactly the option's place from 0 or 1 (`sharedIn`, `placeOnly` in `src/choice.ts`); anything else is `••••`, class names one by one, a number that merely grows by one included (a year, a floor). An option's part of the list is the option and what wraps it alone (`unitOf`), and its peers are compared part by part. A new reader of an option's attributes, or of the elements in it, takes them through `shownEchoes` on the page's own element, never on a copy: a copy has lost the list around it (`cleanedHtml` maps each copied node to its original). `rememberChoice` keeps what the mask hid in the option chosen, for the field that shows it afterwards (`withoutChosen`).
- Text that is a value (`isValueText` in `src/mask.ts`: a text area, an editable element, a native select, a `combobox` or an `option` built from other elements) is masked as a whole with the mask option, the options around a chosen one included: one masked option among clear ones would name the choice by elimination.
- An exception thrown while a step is built in the content script drops the step without a word: the recording simply misses it. A `RegExp` with the `u` flag refuses an escaped character that needs none (`\-` outside a class) and throws; a run on a third-party page that counts its steps catches such a loss, a check that only greps for secrets does not.
- MUI's select opens on the press: Playwright's `click()` on it, as a tester's, ends with the click on `body` (`clickedOf` in `src/content.ts`). The demo of it is the "Priorité" select of `e2e/material-app.ts`.
