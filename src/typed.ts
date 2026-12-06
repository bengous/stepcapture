// The value the tester typed last in each text field, as the page last left it after their keystroke. A page may take
// a typed value and empty the field: a chip input turns it into a chip on Enter, a search box clears once it has
// searched. The field then no longer holds what the tester typed, and no step's value says it; this keeps it, so
// that the recorder can remember it to mask where the page shows it again (`rememberValue` in `src/mask.ts`).

const typed = new WeakMap<Element, string>();

function textFieldOf(event: Event): HTMLInputElement | HTMLTextAreaElement | null {
  const target = event.composedPath()[0] ?? event.target;
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
    ? target
    : null;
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
export function watchTyping(taken: (field: Element, value: string) => void): void {
  const check = (event: Event): void => {
    const field = textFieldOf(event);
    const last = field === null ? undefined : typed.get(field);
    if (field !== null && last !== undefined && !shown(field.value).includes(shown(last))) {
      typed.set(field, field.value);
      taken(field, last);
    }
  };
  addEventListener("beforeinput", check, true);
  addEventListener("focusout", check, true);
  addEventListener(
    "input",
    (event) => {
      const field = textFieldOf(event);
      if (field !== null) {
        typed.set(field, field.value);
      }
    },
    true,
  );
}

/** What the tester typed last in `field`, which the page may have emptied since; `""` for nothing typed. */
export function typedLast(field: Element): string {
  return typed.get(field) ?? "";
}
