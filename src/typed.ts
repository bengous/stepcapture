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

/**
 * Follows what the tester types: when a field no longer holds, as they type again or press Enter (Chromium sends a
 * `beforeinput` for it after the page's `keydown`, unless the page prevents the key), the value they had typed in it,
 * the page took that value, and `taken` receives it. A field the page empties on a key it prevents (Angular Material's
 * chip input) is left still empty: the step's `typedLast` says what was typed.
 */
export function watchTyping(taken: (field: Element, value: string) => void): void {
  addEventListener(
    "beforeinput",
    (event) => {
      const field = textFieldOf(event);
      const last = field === null ? undefined : typed.get(field);
      if (field !== null && last !== undefined && last !== field.value) {
        taken(field, last);
      }
    },
    true,
  );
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
