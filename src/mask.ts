// What Stepcapture masks of a value the tester typed or chose: the value itself (`valueOf` in `src/element.ts`), and
// what the page repeats of it in attributes and in a text area's text, which would otherwise reach the opening tag, the
// locators, the DOM block and the element card.
import type { Attribute } from "./describe.ts";

export const MASK = "••••";

// Attributes a page fills from a control's value, so that they repeat what the tester typed or chose: React keeps a
// controlled field's `value` attribute equal to its value; Angular in development mode mirrors each bound directive
// input as `ng-reflect-<input>`, `ngModel` as `ng-reflect-model` and a `value` input as `ng-reflect-value`, on the field
// or on the host element of a custom control (a select, a radio group, a component that wraps a field), and a slider's
// indicator as `ng-reflect-value-indicator-text`; a range widget states its value in `aria-valuenow` and
// `aria-valuetext`, as Angular Material's slider does.
const ECHOES =
  /^(?:value|aria-valuenow|aria-valuetext|ng-reflect-(?:[a-z\d-]+-)?(?:model|value)(?:-[a-z\d-]+)?)$/u;

/** Whether the page wrote this attribute from a control's value. */
export function isEcho(name: string): boolean {
  return ECHOES.test(name);
}

/**
 * Whether `element` is a password field or holds one, as the host of a component that wraps it does: a value it
 * echoes is the password.
 */
export function holdsPassword(element: Element): boolean {
  return [element, ...element.querySelectorAll("input[type]")].some(
    (one) => one.localName === "input" && one.getAttribute("type")?.toLowerCase() === "password",
  );
}

/** Whether the values `element` echoes are masked: a password's always, every one with `maskValues`. */
export function masksEchoes(element: Element, maskValues: boolean): boolean {
  return maskValues || holdsPassword(element);
}

/** The attribute's value as shown: an echo's masked when `masks`, but for an empty one, which repeats nothing. */
export function shownValue([name, value]: Attribute, masks: boolean): string {
  return masks && value !== "" && isEcho(name) ? MASK : value;
}

/** `attributes` with each echo masked when `masks`. */
export function maskedEchoes(
  attributes: readonly Attribute[],
  masks: boolean,
): readonly Attribute[] {
  return attributes.map((attribute): Attribute => [attribute[0], shownValue(attribute, masks)]);
}

/** Masks the text inside each text area of `root`, which React writes as a controlled text area's value. */
export function maskTextAreas(root: Element): void {
  for (const area of [root, ...root.querySelectorAll("textarea")]) {
    if (area.localName === "textarea" && area.textContent !== "") {
      area.textContent = MASK;
    }
  }
}

/** The element's text, a text area's masked with `maskValues`. */
export function shownContentOf(element: Element, maskValues: boolean): string {
  if (
    !maskValues ||
    (element.localName !== "textarea" && element.querySelector("textarea") === null)
  ) {
    return element.textContent;
  }
  const copy = element.cloneNode(true);
  if (!(copy instanceof Element)) {
    throw new TypeError("An element cloned to something else.");
  }
  maskTextAreas(copy);
  return copy.textContent;
}
