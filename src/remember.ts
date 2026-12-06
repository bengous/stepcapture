// What a step makes the recorder remember of the page, to mask where the page shows it again
// (`rememberValue` in `src/mask.ts`).
import { editableText, isEditingHost } from "./editable.ts";
import { choiceAround, isPasswordField, rememberValue } from "./mask.ts";
import type { ElementStepKind } from "./session.ts";
import { typedLast } from "./typed.ts";

/** Remembers `text`, and each of its lines, which the page may show apart (a preview, a title, a list item). */
export function rememberText(text: string, password: boolean): void {
  rememberValue(text, password);
  for (const line of text.split("\n")) {
    rememberValue(line, password);
  }
}

/**
 * Keeps in this page's memory the value the step masks, so that it is masked where the page shows it again: a typed
 * value, a native select's chosen options, a choice in a select built from other elements; a password always.
 */
export function rememberStep(kind: ElementStepKind, element: Element, maskValues: boolean): void {
  if (
    kind === "fill" &&
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
  ) {
    const password = isPasswordField(element);
    if (maskValues || password) {
      rememberValue(element.value, password);
      // What the tester typed last, which the page may have taken: a chip input empties on Enter.
      rememberValue(typedLast(element), password);
    }
    return;
  }
  if (!maskValues) {
    return;
  }
  if (kind === "fill" && isEditingHost(element)) {
    rememberText(editableText(element), false);
    rememberText(typedLast(element), false);
    return;
  }
  if (kind === "select" && element instanceof HTMLSelectElement) {
    for (const option of element.selectedOptions) {
      rememberValue(option.text, false);
    }
    return;
  }
  const choice = choiceAround(element);
  if (choice !== null) {
    rememberValue(choice.textContent, false);
    rememberValue(choice.getAttribute("aria-label") ?? "", false);
  }
}
