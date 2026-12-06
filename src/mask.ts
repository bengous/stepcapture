// What Stepcapture masks of a value the tester typed or chose: the value itself (`valueOf` in `src/element.ts`), and
// what the page repeats of it in attributes and in a text area's text, which would otherwise reach the opening tag, the
// locators, the DOM block and the element card; the text typed in an element the page makes editable; the text of a
// choice in a select built from other elements; and a typed value the page shows again anywhere (`hidingRepeats`).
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

// What may hold a value as its text: `isValueText` decides.
const VALUE_TEXT = "textarea, [contenteditable], select, [role]";

// Attributes by which a page names an option it built from other elements: its label, its title, the value it stands
// for (MUI's `data-value`). Of the option chosen they say the choice.
const NAMING =
  /^(?:aria-label|title|label|value|data-(?:[a-z\d-]+-)?(?:value|label|text|name|title))$/u;

/** The shortest typed value whose repeats are masked: a shorter one would mask ordinary words everywhere. */
export const REPEAT_FLOOR = 4;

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
  const choice = maskValues && isChoice(element);
  return ([name, value]) => {
    if (value === "") {
      return value;
    }
    if (
      (isEcho(name) && (secret || (maskValues && (name !== "value" || typedValue)))) ||
      (choice && NAMING.test(name))
    ) {
      return MASK;
    }
    return withoutRepeats(value);
  };
}

/** Whether the page makes `element` editable: the tester types its text, as in a rich text editor. */
export function isEditable(element: Element): boolean {
  return (element.getAttribute("contenteditable") ?? "false").toLowerCase() !== "false";
}

/** Whether the tester types the text of `element`: a text area, where React also writes a controlled one's value, or an editable element. */
function isTypedText(element: Element): boolean {
  return element.localName === "textarea" || isEditable(element);
}

function roleOf(element: Element): string {
  return (element.getAttribute("role") ?? "").trim().split(/\s+/u)[0]?.toLowerCase() ?? "";
}

/**
 * Whether `element` is an option of a select built from other elements, as MUI and Angular Material build theirs: its
 * text is a value the tester chooses, as a native select's chosen option is. A native `<option>` is told by its select.
 */
export function isChoice(element: Element): boolean {
  return element.localName !== "option" && roleOf(element) === "option";
}

/** The option `element` is or sits in, of a select built from other elements; `null` for none. */
export function choiceAround(element: Element): Element | null {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (isChoice(current)) {
      return current;
    }
  }
  return null;
}

/**
 * Whether the text of `element` is a value the tester typed or chose, masked with the mask option: a text area's or an
 * editable element's; a native select's, its options, one of which is chosen; an option's of a select built from other
 * elements; a combobox's built from other elements, which shows the option chosen.
 */
export function isValueText(element: Element): boolean {
  return (
    isTypedText(element) ||
    element.localName === "select" ||
    isChoice(element) ||
    roleOf(element) === "combobox"
  );
}

/** The element `element` is or sits in whose text is a value (`isValueText`); `null` for none. */
export function valueTextAround(element: Element): Element | null {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (isValueText(current)) {
      return current;
    }
  }
  return null;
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

// A select built from other elements shows a zero-width space when nothing is chosen (MUI): blank too.
function blank(text: string): boolean {
  return text.replaceAll(/[\s\u200B-\u200D\uFEFF]/gu, "") === "";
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
 * Masks the value text in `root`, a copy of a part of the page (`isValueText`): each text of a text area, an editable
 * element, a select, an option or a combobox, the elements in it kept. `within` says that the part itself sat in one.
 */
export function maskTypedText(root: Element, within: boolean): void {
  const typed = within
    ? [root]
    : [root, ...root.querySelectorAll(VALUE_TEXT)].filter((one) => isValueText(one));
  for (const one of typed) {
    maskTextNodes(one);
  }
}

function shownContent(node: Node): string {
  if (!(node instanceof Element)) {
    return node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : "";
  }
  if (isValueText(node)) {
    return blank(node.textContent) ? "" : MASK;
  }
  return Array.from(node.childNodes, (child) => shownContent(child)).join("");
}

/** The element's text; with `maskValues`, the value text in it masked (`isValueText`). */
export function shownContentOf(element: Element, maskValues: boolean): string {
  if (!maskValues) {
    return element.textContent;
  }
  if (valueTextAround(element) !== null) {
    return blank(element.textContent) ? "" : MASK;
  }
  return [...element.querySelectorAll(VALUE_TEXT)].some((one) => isValueText(one))
    ? shownContent(element)
    : element.textContent;
}

// The values the tester typed or chose in this page, kept in the page's memory only, never sent: the page may show
// one again anywhere (a confirmation, a dialog's title, a table row), where no attribute's name says it is a value.
// Each is kept lower-cased with its spaces collapsed, with whether it is a password.
const typedValues = new Map<string, boolean>();
// Which of them the text read now hides: none outside `hidingRepeats`.
let hiding: "none" | "passwords" | "all" = "none";
let pattern: { readonly key: string; readonly regex: RegExp | null } = { key: "", regex: null };

// Characters that draw nothing: an editor's fillers (U+200B, CKEditor's U+2060, U+FEFF), joiners, marks of direction.
// A value is kept without them, and matched with any of them between its characters, so that the text typed in an
// editor that held one is found where the page shows it without, and the other way round.
const INVISIBLE = /\p{Cf}/gu;

const normal = (text: string): string =>
  text.replaceAll(INVISIBLE, "").replaceAll(/\s+/gu, " ").trim();

const escapedChar = (char: string): string => char.replace(/[$()*+.?[\\\]^{|}]/u, String.raw`\$&`);

const spread = (word: string): string => Array.from(word, escapedChar).join(String.raw`\p{Cf}*`);

/** The source of a pattern that finds `value` in the page's text as it is, with invisible characters anywhere in it. */
export function exactSource(value: string): string {
  return spread(value.replaceAll(INVISIBLE, ""));
}

/**
 * The source of a pattern that finds `value` in the page's text whatever its spacing, with invisible characters
 * (`INVISIBLE`) anywhere in it; its case is the flags' work.
 */
export function looseSource(value: string): string {
  return normal(value)
    .split(" ")
    .map((word) => spread(word))
    .join(String.raw`[\s\p{Cf}]+`);
}

/**
 * Keeps `value` to mask where the page shows it again, from `REPEAT_FLOOR` characters on: a password whatever the mask
 * option, any other value with it (`hidingRepeats`).
 */
export function rememberValue(value: string, password: boolean): void {
  const key = normal(value).toLowerCase();
  if (Array.from(key).length >= REPEAT_FLOOR) {
    typedValues.set(key, (typedValues.get(key) ?? false) || password);
  }
}

/** The values remembered (`rememberValue`), lower-cased with their spaces collapsed, with whether each is a password. */
export function rememberedValues(): ReadonlyMap<string, boolean> {
  return typedValues;
}

/**
 * Runs `work`, during which every text read from the page (`withoutRepeats`, `quoted` in `src/describe.ts`) has each
 * remembered value masked: the passwords, and with `maskValues` every value.
 */
export function hidingRepeats<T>(maskValues: boolean, work: () => T): T {
  const before = hiding;
  hiding = maskValues ? "all" : "passwords";
  try {
    return work();
  } finally {
    hiding = before;
  }
}

function hiddenNow(): RegExp | null {
  const values = [...typedValues]
    .filter(([, password]) => hiding === "all" || (hiding === "passwords" && password))
    .map(([value]) => value)
    .toSorted((left, right) => right.length - left.length);
  const key = `${hiding}\u0000${values.join("\u0000")}`;
  if (pattern.key !== key) {
    const alternatives = values.map((value) => looseSource(value));
    pattern = {
      key,
      regex: values.length === 0 ? null : new RegExp(alternatives.join("|"), "giu"),
    };
  }
  return pattern.regex;
}

/** `text` with each remembered value that `hidingRepeats` hides now masked, whatever its case and spacing. */
export function withoutRepeats(text: string): string {
  const regex = hiding === "none" ? null : hiddenNow();
  return regex === null ? text : text.replace(regex, MASK);
}

/** Whether `text` shows a value that `hidingRepeats` hides now. */
export function showsRepeat(text: string): boolean {
  return withoutRepeats(text) !== text;
}

/**
 * Masks the remembered values in each text of `root`, a copy of a part of the page; its attributes are `shownEchoes`'
 * work. A value the page splits across elements (a search match highlighted in it) masks the whole text of the
 * smallest element holding it.
 */
export function maskRepeats(root: Element): void {
  if (hiding === "none" || hiddenNow() === null) {
    return;
  }
  const elements = [root, ...root.querySelectorAll("*")];
  for (const element of elements) {
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        child.textContent = withoutRepeats(child.textContent ?? "");
      }
    }
  }
  for (const element of elements.toReversed()) {
    if (showsRepeat(normal(element.textContent))) {
      maskTextNodes(element);
    }
  }
}
