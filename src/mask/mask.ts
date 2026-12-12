// What Stepcapture masks of a value the tester typed or chose: the value itself (`valueOf` in `src/element/element.ts`), and
// what the page repeats of it in attributes and in a text area's text, which would otherwise reach the opening tag, the
// locators, the DOM block and the element card; the text typed in an element the page makes editable; the text of a
// choice in a select built from other elements; and a typed value the page shows again anywhere (`hidingRepeats`).
// What an attribute shows, an option's included, is `src/mask/choice.ts`'s.

import { looseKey, looseRangesOf, REPEAT_FLOOR, typedLength } from "./fold.ts";
import { describedAround, isChoice, roleOf } from "./option-list.ts";

export { choiceAround, isChoice } from "./option-list.ts";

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

// What may hold a value as its text: `isValueText` decides. An `id` for what labels or describes an option.
const VALUE_TEXT = "textarea, [contenteditable], select, [role], [id]";

export { REPEAT_FLOOR } from "./fold.ts";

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
 * A "show password" button turns the field into one of type `text`: what was a password field stays one, in a step or
 * a card, recording or not.
 */
export function watchShownPasswords(): void {
  new MutationObserver((changes) => {
    for (const { target, oldValue } of changes) {
      if (target instanceof HTMLInputElement && oldValue?.toLowerCase() === "password") {
        rememberPassword(target);
      }
    }
  }).observe(document, { subtree: true, attributeFilter: ["type"], attributeOldValue: true });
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

/** Whether `element` is an input the tester types or chooses a value in: its `value` attribute repeats that value. */
export function isTypedInput(element: Element): boolean {
  return element.localName === "input" && !STATED_INPUTS.has(typeOf(element));
}

/** Whether the page makes `element` editable: the tester types its text, as in a rich text editor. */
export function isEditable(element: Element): boolean {
  return (
    (element.getAttribute("contenteditable") ?? "false").toLowerCase() !== "false" ||
    // A document made editable as a whole (an editor's frame, TinyMCE's classic mode): its body is the editor's root.
    (element === element.ownerDocument.body && element.ownerDocument.designMode === "on")
  );
}

/** Whether the tester types the text of `element`: a text area, where React also writes a controlled one's value, or an editable element. */
function isTypedText(element: Element): boolean {
  return element.localName === "textarea" || isEditable(element);
}

/**
 * Whether the text of `element` is a value the tester typed or chose, masked with the mask option: a text area's or an
 * editable element's; a native select's, its options, one of which is chosen; an option's of a select built from other
 * elements; a combobox's built from other elements, which shows the option chosen; a `listbox`'s, its options' and
 * the headings of its groups, which name a part of the option chosen in them.
 */
export function isValueText(element: Element): boolean {
  return (
    isTypedText(element) ||
    element.localName === "select" ||
    isChoice(element) ||
    roleOf(element) === "combobox" ||
    roleOf(element) === "listbox" ||
    (element.id !== "" && describesChoice(element))
  );
}

/** Whether `element` is what labels or describes an option, outside it (`describedAround`): its text names the option. */
export function describesChoice(element: Element): boolean {
  return describedAround(element, reading)?.described === element;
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
// Each is kept as it is looked for (`looseKey` in `src/mask/fold.ts`), with whether it is a password.
const typedValues = new Map<string, boolean>();
// Which of them the text read now hides: none outside `hidingRepeats`.
let hiding: "none" | "passwords" | "all" = "none";
// How many times `typedValues` changed, to work out again which of them are hidden.
let remembered = 0;
let hidden: { readonly key: string; readonly values: readonly string[] } = { key: "", values: [] };
// One reading of the page by `hidingRepeats`, during which the page does not change: what is worked out of it may be kept
// for that reading (`src/mask/choice.ts`).
let reading: object | null = null;

/**
 * Keeps `value` to mask where the page shows it again, from `REPEAT_FLOOR` characters on: a password whatever the mask
 * option, any other value with it (`hidingRepeats`).
 */
export function rememberValue(value: string, password: boolean): void {
  const key = looseKey(value);
  if (key !== "" && typedLength(value) >= REPEAT_FLOOR) {
    const secret = (typedValues.get(key) ?? false) || password;
    if (typedValues.get(key) !== secret) {
      typedValues.set(key, secret);
      remembered += 1;
    }
  }
}

// What the recorders of the frames of this one's origin remember (`rememberedAround` in `src/screenshots/frame-memory.ts`), read
// once for each reading of the page: a text typed in a frame and shown by its page, or the other way round. Kept with
// a key that says when they changed, since `remembered` counts this recorder's own values only.
let others: () => ReadonlyMap<string, boolean> = () => new Map();
let othersNow: { readonly values: ReadonlyMap<string, boolean>; readonly key: string } | null =
  null;

/** Lets every text read from the page mask what the recorders of the frames around read by `read` remember too. */
export function maskingAlso(read: () => ReadonlyMap<string, boolean>): void {
  others = read;
}

/** The values remembered (`rememberValue`), as they are looked for (`looseKey`), with whether each is a password. */
export function rememberedValues(): ReadonlyMap<string, boolean> {
  return typedValues;
}

/**
 * Runs `work`, during which every text read from the page (`withoutRepeats`, `quoted` in `src/element/describe.ts`) has each
 * remembered value masked: the passwords, and with `maskValues` every value.
 */
export function hidingRepeats<T>(maskValues: boolean, work: () => T): T {
  const before = hiding;
  const outer = reading;
  const outerOthers = othersNow;
  hiding = maskValues ? "all" : "passwords";
  reading = {};
  othersNow = null;
  try {
    return work();
  } finally {
    hiding = before;
    reading = outer;
    othersNow = outerOthers;
  }
}

/** The reading of the page `hidingRepeats` runs now; `null` outside it. */
export function currentReading(): object | null {
  return reading;
}

function hiddenNow(): readonly string[] {
  if (hiding === "none") {
    return [];
  }
  if (othersNow === null) {
    const values = others();
    othersNow = {
      values,
      key: Array.from(values, ([value, password]) => `${value}\u0001${String(password)}`).join(
        "\u0000",
      ),
    };
  }
  const key = `${hiding}\u0000${String(remembered)}\u0000${othersNow.key}`;
  if (hidden.key !== key) {
    const all = new Map(typedValues);
    for (const [value, password] of othersNow.values) {
      all.set(value, all.get(value) === true || password);
    }
    hidden = {
      key,
      values: [...all]
        .filter(([, password]) => hiding === "all" || password)
        .map(([value]) => value),
    };
  }
  return hidden.values;
}

/**
 * `text` with each remembered value that `hidingRepeats` hides now masked, whatever its case, spacing, accents and
 * Unicode form (`looseRangesOf` in `src/mask/fold.ts`).
 */
export function withoutRepeats(text: string): string {
  const values = hiddenNow();
  if (values.length === 0) {
    return text;
  }
  let shown = "";
  let last = 0;
  for (const [start, end] of looseRangesOf(text)(values)) {
    shown += `${text.slice(last, start)}${MASK}`;
    last = end;
  }
  return `${shown}${text.slice(last)}`;
}

/** Whether `text` shows a value that `hidingRepeats` hides now. */
export function showsRepeat(text: string): boolean {
  return withoutRepeats(text) !== text;
}

/** The text nodes in `node`, in order. */
function textNodesIn(node: Node, into: Node[] = []): Node[] {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      into.push(child);
    } else {
      textNodesIn(child, into);
    }
  }
  return into;
}

/**
 * Whether the text of `nodes`, read as one with those in `whole` as `MASK`, shows a value that `hidingRepeats` hides
 * across two of them: a value the page split across elements.
 */
function showsSplitRepeat(nodes: readonly Node[], whole: ReadonlySet<Node>): boolean {
  let text = "";
  const starts: number[] = [];
  for (const node of nodes) {
    starts.push(text.length);
    text += whole.has(node) ? MASK : (node.textContent ?? "");
  }
  const nodeAt = (at: number): number => starts.findLastIndex((start) => start <= at);
  return looseRangesOf(text)(hiddenNow()).some(([start, end]) => nodeAt(start) !== nodeAt(end - 1));
}

/**
 * Masks the remembered values in each text of `root`, a copy of a part of the page; its attributes are `shownEchoes`'
 * work. A value the page splits across elements (a search match highlighted in it) masks the whole text of the
 * smallest element holding it, found in the text as the page wrote it: masking first a shorter value in one of its
 * pieces (`Jean` highlighted in `Jean-Pierre Dupont`) would hide the longer one, and leave the rest of it readable.
 */
export function maskRepeats(root: Element): void {
  if (hiddenNow().length === 0) {
    return;
  }
  const whole = new Set<Node>();
  for (const element of [root, ...root.querySelectorAll("*")].toReversed()) {
    const nodes = textNodesIn(element);
    if (nodes.length > 1 && showsSplitRepeat(nodes, whole)) {
      for (const node of nodes) {
        whole.add(node);
      }
    }
  }
  for (const node of textNodesIn(root)) {
    const text = node.textContent ?? "";
    if (!whole.has(node)) {
      node.textContent = withoutRepeats(text);
    } else if (!blank(text)) {
      node.textContent = MASK;
    }
  }
}
