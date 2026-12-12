// The value the tester typed last in each text field, as the page last left it after their keystroke. A page may take
// a typed value and empty the field: a chip input turns it into a chip on Enter, a search box clears once it has
// searched. The field then no longer holds what the tester typed, and no step's value says it; this keeps it, so
// that the recorder can remember it to mask where the page shows it again (`rememberValue` in `src/mask/mask.ts`). An
// editable element (a rich text editor) is one field, its root: a chat box empties it once Enter sends its text.
import { editableText, editingHostOf } from "./editable.ts";
import { listen } from "./listen.ts";

const typed = new WeakMap<Element, string>();
// The text each field held as it took the focus, or as the browser last said it changed: what its `change` compares.
const held = new WeakMap<Element, string>();

/** The text field, or the editable element's root, an event is for; `null` for another element. */
function textFieldOf(event: Event): Element | null {
  const target = event.composedPath()[0] ?? event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return target;
  }
  return target instanceof Element ? editingHostOf(target) : null;
}

function textOf(field: Element): string {
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
    ? field.value
    : editableText(field);
}

// Letters and digits only, in one case: a page that formats what is typed (upper case, digit groups) still shows it.
const shown = (text: string): string => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, "");

/**
 * Follows what the tester types. When a field no longer shows, in any case or format, the value they typed last in it,
 * the page took that value, and `taken` receives it: checked as they type again or press Enter (Chromium sends a
 * `beforeinput` for it after the page's `keydown`, unless the page prevents the key), and as the field loses focus to
 * a click or Tab elsewhere, which may make no step. A field the page empties on a key it prevents (Angular Material's
 * chip input) and that a step then leaves says it through `typedLast`. A value the page only reformats is not taken:
 * its prefixes, typed one key at a time, are never remembered.
 */
export function watchTyping(
  taken: (field: Element, value: string) => void,
  following: () => boolean,
): void {
  const check = (event: Event): void => {
    const field = textFieldOf(event);
    const last = field === null ? undefined : typed.get(field);
    if (field === null || last === undefined) {
      return;
    }
    const now = textOf(field);
    if (!shown(now).includes(shown(last))) {
      typed.set(field, now);
      taken(field, last);
    }
  };
  listen("beforeinput", check, true);
  listen("focusout", check, true);
  const hold = (event: Event): void => {
    const field = textFieldOf(event);
    // An editor's text is read from its layout: only while recording, as below.
    if (
      field !== null &&
      (following() || field.localName === "input" || field.localName === "textarea")
    ) {
      held.set(field, textOf(field));
    }
  };
  listen("focusin", hold, true);
  listen("change", hold, true);
  listen(
    "input",
    (event) => {
      const field = textFieldOf(event);
      // An editor's text is read from its layout: only while recording, not on each key of every page.
      if (
        field !== null &&
        (following() || field.localName === "input" || field.localName === "textarea")
      ) {
        typed.set(field, textOf(field));
      }
    },
    true,
  );
}

/**
 * Whether `field` holds another text than as it took the focus, as a browser decides to send `change` when it is left;
 * `true` when its focus came unseen.
 */
export function changedSinceFocus(field: Element): boolean {
  return held.get(field) !== textOf(field);
}

/**
 * What the tester typed last in `field`, a text field or an editable element's root, which the page may have emptied
 * since; `""` for nothing typed.
 */
export function typedLast(field: Element): string {
  return typed.get(field) ?? "";
}
