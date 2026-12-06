---
paths:
  - "src/mask.ts"
  - "src/fold.ts"
  - "src/option-list.ts"
  - "src/repeats.ts"
  - "src/choice.ts"
  - "src/remember.ts"
  - "src/editable.ts"
  - "src/key-choice.ts"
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
- Inside an option built from other elements, with the mask, an attribute is kept only when it says a state or a place (`STATE_ATTRIBUTES`) or when every option of the list carries it, the same or with a number that is exactly the option's place from 0 or 1 (`sharedIn`, `placeOnly` in `src/choice.ts`); anything else is `••••`, class names one by one, a number that merely grows by one included (a year, a floor). An option's part of the list is the option and what wraps it alone (`unitOf`), and its peers are compared part by part. With no `listbox` around, the list is the nearest element that holds another option (`looseListOf`). An element an option names by its `id` (`aria-describedby`, `aria-labelledby`, `aria-details`) and no other option does is part of that option, outside it (`describedAround` in `src/option-list.ts`): its text is a value (`isValueText`), which a copy cannot tell (no document around it), so `cleanedHtml` masks it by the original. A new reader of an option's attributes, or of the elements in it, takes them through `shownEchoes` on the page's own element, never on a copy: a copy has lost the list around it (`cleanedHtml` maps each copied node to its original). `rememberChoice` keeps what the mask hid in the option chosen, for the field that shows it afterwards (`withoutChosen`).
- Text that is a value (`isValueText` in `src/mask.ts`: a text area, an editable element, a native select, a `combobox` or an `option` built from other elements) is masked as a whole with the mask option, the options around a chosen one included: one masked option among clear ones would name the choice by elimination.
- An exception thrown while a step is built in the content script drops the step without a word: the recording simply misses it. A `RegExp` with the `u` flag refuses an escaped character that needs none (`\-` outside a class) and throws; a run on a third-party page that counts its steps catches such a loss, a check that only greps for secrets does not.
- MUI's select opens on the press: Playwright's `click()` on it, as a tester's, ends with the click on `body` (`clickedOf` in `src/content.ts`). The demo of it is the "Priorité" select of `e2e/material-app.ts`.
- An editable element is one field, its root (`editingHostOf` in `src/editable.ts`): its step is a `fill` written as the focus leaves it or the next step comes, and its text is remembered whole and line by line (`rememberStep` in `src/remember.ts`), with what was typed last in it, which a chat editor empties on Enter (`src/typed.ts`, read only while recording: it reads the layout).
- A value and the page's text are compared folded, both sides (`src/fold.ts`): without the characters that draw nothing (`\p{Cf}`: an editor's U+200B or CKEditor's U+2060 by the caret), in NFKD without the combining marks (an NFD repeat, a title in capitals without accents, full-width letters), and for a remembered value whatever its case and spacing (`loosened`). Each value is looked for as a string in the folded text and each part found mapped back to the text as written (`rangesOf`), by the text export (`withoutRepeats`) and the screenshots' net (`repeatsIn`, all the text nodes of a document searched as one text): folding one side only let a chat message typed after a filler, or an NFD repeat, through, in the next step's name, its XPath candidates and its image. Never build a `RegExp` from a value: Chromium refuses a pattern of a few thousand words (a long text an editor or a text area held, remembered whole) with "Stack overflow", every later step then threw and was dropped, and a class between a pattern's characters (`\p{Cf}*`) made a long page's text 20 times slower (#49). `text.normalize()` on a whole long text is slower than a character at a time with a cache (measured: 1.9 MB, 600 ms against 170 ms).
- An event the recorder hears on `window` is retargeted to a shadow root's host: read the element from `composedPath()[0]` (`input`, `focusout`, `click`), never `target`, or an editor in an open shadow root makes no step and nothing is remembered.
- A keyboard choice is read at `keydown`, in the capture phase, before the page closes its list (`src/key-choice.ts`). Angular Material 20 renders a select's panel inside the select's own element, as a popover: the select contains its options, and a check that the opener does not contain the option dropped the opening click there. A native button option gets a click from the browser for the same Enter (`detail` 0): it is the same choice, not a second step.
