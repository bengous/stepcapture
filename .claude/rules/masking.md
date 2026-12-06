---
paths:
  - "src/mask.ts"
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

- A typed or chosen value is masked where the page repeats it through one choke point: every text a step takes from the page goes through `quoted` (`src/describe.ts`), which masks the values `rememberValue` kept while `hidingRepeats` runs (`targetOf`, the step's and the card's page title). A new text read from the page goes through `quoted` before any `cut` or `slice`, or a cut can leave a part of a value. Attributes go through `shownEchoes`, the DOM block's texts through `maskRepeats`, and `targetOf` drops an XPath candidate that holds `••••` or a remembered value before ranking; the absolute path, which holds no text, stays a candidate. A candidate narrowed by its rank (`rankXPaths`) wraps one that passed that filter; a new kind of candidate takes its texts through `quoted` and its attribute values from `shownAttributesOf` or `withoutRepeats` (`src/anchors.ts`), so that the filter sees what is masked, and never reads an attribute that says a value (`UNSTABLE` in `src/locators.ts`).
- Text that is a value (`isValueText` in `src/mask.ts`: a text area, an editable element, a native select, a `combobox` or an `option` built from other elements) is masked as a whole with the mask option, the options around a chosen one included: one masked option among clear ones would name the choice by elimination.
- An exception thrown while a step is built in the content script drops the step without a word: the recording simply misses it. A `RegExp` with the `u` flag refuses an escaped character that needs none (`\-` outside a class) and throws; a run on a third-party page that counts its steps catches such a loss, a check that only greps for secrets does not.
- MUI's select opens on the press: Playwright's `click()` on it, as a tester's, ends with the click on `body` (`clickedOf` in `src/content.ts`). The demo of it is the "Priorité" select of `e2e/material-app.ts`.
- An editable element is one field, its root (`editingHostOf` in `src/editable.ts`): its step is a `fill` written as the focus leaves it or the next step comes, and its text is remembered whole and line by line (`rememberStep` in `src/remember.ts`), with what was typed last in it, which a chat editor empties on Enter (`src/typed.ts`, read only while recording: it reads the layout).
- A remembered value is kept without the characters that draw nothing (`\p{Cf}`: an editor's U+200B or CKEditor's U+2060 by the caret) and matched with any of them between its characters (`looseSource`, `exactSource` in `src/mask.ts`, used by the text export and the screenshots' net): stripping one side only let a chat message typed after a filler through, in the next step's name, its XPath candidates and its image.
- An event the recorder hears on `window` is retargeted to a shadow root's host: read the element from `composedPath()[0]` (`input`, `focusout`, `click`), never `target`, or an editor in an open shadow root makes no step and nothing is remembered.
- A keyboard choice is read at `keydown`, in the capture phase, before the page closes its list (`src/key-choice.ts`). Angular Material 20 renders a select's panel inside the select's own element, as a popover: the select contains its options, and a check that the opener does not contain the option dropped the opening click there. A native button option gets a click from the browser for the same Enter (`detail` 0): it is the same choice, not a second step.
