// What Stepcapture masks of a value the tester typed or chose: the value itself (`valueOf` in `src/element.ts`), and
// what the page repeats of it in attributes and in a text area's text, which would otherwise reach the opening tag, the
// locators, the DOM block and the element card; and the text typed in an element the page makes editable.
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

// Inputs whose `value` attribute the application states and the tester never types: what a box or a radio button
// stands for, a button's label. A hidden input is not among them: component libraries keep a chosen value in one.
const STATED_INPUTS: ReadonlySet<string> = new Set([
  "button",
  "checkbox",
  "image",
  "radio",
  "reset",
  "submit",
]);

const TYPED_TEXT = "textarea, [contenteditable]";

// The fields that were of type `password` and no longer are: a "show password" button turns the field into one of
// type `text`, and what the tester typed in it is the password still.
const shownPasswords = new WeakSet<Element>();

/** Whether the page wrote this attribute from a control's value. */
export function isEcho(name: string): boolean {
  return ECHOES.test(name);
}

function typeOf(input: Element): string {
  return input.getAttribute("type")?.toLowerCase() ?? "";
}

/** Keeps `field` a password field whatever type the page gives it afterwards. */
export function rememberPassword(field: Element): void {
  shownPasswords.add(field);
}

/**
 * Whether `element` is a password field: by its type, by the type it had before the page showed its value
 * (`rememberPassword`), or because the page asks the browser to fill it with the current password. `new-password`
 * says nothing: pages put it on ordinary fields to keep the browser from filling them.
 */
export function isPasswordField(element: Element): boolean {
  return (
    element.localName === "input" &&
    (typeOf(element) === "password" ||
      shownPasswords.has(element) ||
      (element.getAttribute("autocomplete") ?? "")
        .toLowerCase()
        .split(/\s+/u)
        .includes("current-password"))
  );
}

function passwordFieldsIn(root: Element | ShadowRoot): Element[] {
  return Array.from(root.querySelectorAll("*")).flatMap((one) => [
    ...(isPasswordField(one) ? [one] : []),
    ...(one.shadowRoot === null ? [] : passwordFieldsIn(one.shadowRoot)),
  ]);
}

/**
 * The elements of `root`, itself included, that are a password field or hold one, as the host of a component that
 * wraps it does, in its children or in its open shadow root: a value one of them echoes is the password.
 */
export function passwordHolders(root: Element): ReadonlySet<Element> {
  const holders = new Set<Element>();
  const fields = [
    ...(isPasswordField(root) ? [root] : []),
    ...passwordFieldsIn(root),
    ...(root.shadowRoot === null ? [] : passwordFieldsIn(root.shadowRoot)),
  ];
  for (const field of fields) {
    for (let current: Node | null = field; current !== null;) {
      if (current instanceof Element) {
        holders.add(current);
      }
      if (current === root) {
        break;
      }
      current = current instanceof ShadowRoot ? current.host : current.parentNode;
    }
  }
  return holders;
}

/** Whether `element` is a password field or holds one. */
export function holdsPassword(element: Element): boolean {
  return passwordHolders(element).has(element);
}

/**
 * What to show of each attribute of `element`: the value of an echo masked, but for an empty one, which repeats
 * nothing. Every echo of an element that is or holds a password (`secret`), whatever the mask option; with
 * `maskValues`, every echo of any element, `value` only on an input the tester types or chooses a value in: an
 * option's, a radio button's and a button's `value` are the application's own.
 */
export function shownEchoes(
  element: Element,
  maskValues: boolean,
  secret: boolean = holdsPassword(element),
): (attribute: Attribute) => string {
  const typedValue = element.localName === "input" && !STATED_INPUTS.has(typeOf(element));
  return ([name, value]) =>
    value !== "" && isEcho(name) && (secret || (maskValues && (name !== "value" || typedValue)))
      ? MASK
      : value;
}

/** Whether the page makes `element` editable: the tester types its text, as in a rich text editor. */
export function isEditable(element: Element): boolean {
  return (element.getAttribute("contenteditable") ?? "false").toLowerCase() !== "false";
}

/** Whether the tester types the text of `element`: a text area, where React also writes a controlled one's value, or an editable element. */
function isTypedText(element: Element): boolean {
  return element.localName === "textarea" || isEditable(element);
}

/** The typed text `element` is or sits in, as a paragraph of an editable element does; `null` for none. */
export function typedTextAround(element: Element): Element | null {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (isTypedText(current)) {
      return current;
    }
  }
  return null;
}

function blank(text: string): boolean {
  return text.trim() === "";
}

function maskTextNodes(node: Node): void {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (!blank(child.textContent ?? "")) {
        child.textContent = MASK;
      }
    } else {
      maskTextNodes(child);
    }
  }
}

/**
 * Masks the typed text in `root`, a copy of a part of the page: each text of a text area and of an editable element,
 * the elements in it kept. `within` says that the part itself sat in typed text.
 */
export function maskTypedText(root: Element, within: boolean): void {
  const typed = within
    ? [root]
    : [root, ...root.querySelectorAll(TYPED_TEXT)].filter((one) => isTypedText(one));
  for (const one of typed) {
    maskTextNodes(one);
  }
}

function shownContent(node: Node): string {
  if (!(node instanceof Element)) {
    return node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : "";
  }
  if (isTypedText(node)) {
    return blank(node.textContent) ? "" : MASK;
  }
  return Array.from(node.childNodes, (child) => shownContent(child)).join("");
}

/** The element's text; with `maskValues`, the typed text in it masked: a text area's, an editable element's. */
export function shownContentOf(element: Element, maskValues: boolean): string {
  if (!maskValues) {
    return element.textContent;
  }
  if (typedTextAround(element) !== null) {
    return blank(element.textContent) ? "" : MASK;
  }
  return element.querySelector(TYPED_TEXT) === null ? element.textContent : shownContent(element);
}
