// What the mask shows of an attribute (`shownEchoes`): what repeats a typed value, and inside an option built from
// other elements whatever says which option it is (`shownInChoice`), the options around the chosen one included, so
// that they do not name it by elimination; then, elsewhere in the page, what repeats the attributes of an option chosen
// (`rememberChoice`).
import type { Attribute } from "./describe.ts";
import {
  choiceAround,
  currentReading,
  holdsPassword,
  isChoice,
  isEcho,
  isTypedInput,
  MASK,
  rememberValue,
  roleOf,
  withoutRepeats,
} from "./mask.ts";

// Attributes that say an option's state or its place in the list, never which option it is: kept inside the options
// with the mask, as the rank of the chosen one is.
const STATE_ATTRIBUTES =
  /^(?:role|tabindex|type|dir|hidden|disabled|focusable|aria-(?:selected|checked|disabled|hidden|expanded|haspopup|posinset|setsize|level|current)|data-stepcapture-target)$/u;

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
  const typedValue = isTypedInput(element);
  const choice = maskValues ? choiceAround(element) : null;
  return ([name, value]) => {
    if (value === "") {
      return value;
    }
    if (isEcho(name) && (secret || (maskValues && (name !== "value" || typedValue)))) {
      return MASK;
    }
    if (choice !== null) {
      return withoutRepeats(shownInChoice(choice, name, value));
    }
    if (!maskValues) {
      return withoutRepeats(value);
    }
    const shown = name === "aria-activedescendant" ? shownDescendant(element, value) : value;
    return withoutRepeats(withoutChosen(name, shown));
  };
}

// What every option of a list carries (`sharedIn`), by the list, for one reading of the page (`currentReading`).
const sharedByReading = new WeakMap<object, WeakMap<Element, ReadonlySet<string>>>();
// The reading `rememberChoice` makes, outside `hidingRepeats`.
let ownReading: object | null = null;

function sharedCache(): WeakMap<Element, ReadonlySet<string>> | null {
  const now = currentReading() ?? ownReading;
  if (now === null) {
    return null;
  }
  const known = sharedByReading.get(now) ?? new WeakMap<Element, ReadonlySet<string>>();
  sharedByReading.set(now, known);
  return known;
}

/** The list `choice` sits in: the nearest `listbox` around it, else its parent; `null` for none. */
function listOf(choice: Element): Element | null {
  for (let current = choice.parentElement; current !== null; current = current.parentElement) {
    if (roleOf(current) === "listbox") {
      return current;
    }
  }
  return choice.parentElement;
}

/** An attribute value's shape, its numbers left out, under its name: `id`, `mat-option-#`. */
function slotOf(name: string, value: string): string {
  return `${name}\u0000${value.replaceAll(/\d+/gu, "#")}`;
}

/** Each value `option` and the elements in it carry, a class by its names, by its shape, with the numbers in it. */
function slotsOf(option: Element): Map<string, number[][]> {
  const slots = new Map<string, number[][]>();
  for (const node of [option, ...option.querySelectorAll("*")]) {
    for (const { name, value } of Array.from(node.attributes)) {
      if (STATE_ATTRIBUTES.test(name)) {
        continue;
      }
      for (const one of name === "class" ? value.split(/\s+/u).filter(Boolean) : [value]) {
        const slot = slotOf(name, one);
        const numbers = Array.from(one.matchAll(/\d+/gu), (match) => Number(match[0]));
        slots.set(slot, [...(slots.get(slot) ?? []), numbers]);
      }
    }
  }
  return slots;
}

/** Whether the numbers at one place of a value are the same in every option, or count the options as they come. */
function counts(numbers: readonly number[]): boolean {
  const [first = 0] = numbers;
  return (
    numbers.every((number) => number === first) ||
    numbers.every((number, index) => number - index === first)
  );
}

/**
 * The values that every option of `list` carries, by their shape (`slotOf`): the same in each, or but for a number that
 * counts the options (`react-select-3-option-2`), which says their place and nothing else. None with a single option:
 * nothing then tells what names it from what names the list.
 */
function sharedIn(list: Element): ReadonlySet<string> {
  const cache = sharedCache();
  const known = cache?.get(list);
  if (known !== undefined) {
    return known;
  }
  const options = [...list.querySelectorAll("[role]")].filter((one) => isChoice(one));
  const found = new Set<string>();
  const [first, ...others] = options.map((option) => slotsOf(option));
  if (first !== undefined && others.length > 0) {
    for (const [slot, places] of first) {
      const each = others.map((slots) => slots.get(slot));
      const all = [places, ...each];
      if (
        each.every((one) => one?.length === places.length) &&
        places.every((numbers, place) =>
          numbers.every((_, index) => counts(all.map((one) => one?.[place]?.[index] ?? -1))),
        )
      ) {
        found.add(slot);
      }
    }
  }
  cache?.set(list, found);
  return found;
}

/**
 * What to show of an attribute of an option built from other elements, or of an element in one, with the mask: what
 * says its state or its place, and what every option of its list carries; any other value is masked, a class by each
 * of its names. A code, a link, an image's `alt` would otherwise name the choice, and the same of every option around
 * it, by elimination.
 */
function shownInChoice(choice: Element, name: string, value: string): string {
  if (STATE_ATTRIBUTES.test(name)) {
    return value;
  }
  const list = listOf(choice);
  const kept = list === null ? new Set<string>() : sharedIn(list);
  if (name !== "class") {
    return kept.has(slotOf(name, value)) ? value : MASK;
  }
  return value
    .split(/\s+/u)
    .filter(Boolean)
    .map((one) => (kept.has(slotOf(name, one)) ? one : MASK))
    .filter((one, index, all) => one !== MASK || all[index - 1] !== MASK)
    .join(" ");
}

/** An `aria-activedescendant` naming an option: its `id` as the option shows it with the mask. */
function shownDescendant(element: Element, id: string): string {
  const root = element.getRootNode();
  // oxlint-disable-next-line unicorn/prefer-query-selector -- an id is not always a CSS identifier (`1st`).
  const named = (root instanceof ShadowRoot ? root : element.ownerDocument).getElementById(id);
  const choice = named === null ? null : choiceAround(named);
  return choice === null ? id : shownInChoice(choice, "id", id);
}

// The attribute values and class names of the options chosen in this page that the mask hides in the options
// (`shownInChoice`), to mask where an attribute repeats one whole, whatever its length: the field that shows the choice
// may carry its code (a flag's class `iti__ch`), or name the option (`aria-activedescendant`).
const chosenAttributes = new Set<string>();

/**
 * Keeps what a choice in a select built from other elements says of the option chosen, to mask where the page shows it
 * again: its text and each text in it (`rememberValue`); each attribute value of it that the mask hides, as a text
 * from `REPEAT_FLOOR` characters on and as a whole attribute value from two characters on, but for its class names,
 * words a page uses everywhere, kept as whole names only.
 */
export function rememberChoice(choice: Element): void {
  const outer = ownReading;
  ownReading = {};
  try {
    rememberChoiceIn(choice);
  } finally {
    ownReading = outer;
  }
}

function rememberChoiceIn(choice: Element): void {
  rememberValue(choice.textContent, false);
  const walker = choice.ownerDocument.createTreeWalker(choice, NodeFilter.SHOW_TEXT);
  while (walker.nextNode() !== null) {
    rememberValue(walker.currentNode.textContent ?? "", false);
  }
  const attributes = [choice, ...choice.querySelectorAll("*")].flatMap((node) =>
    Array.from(node.attributes).filter(
      ({ name, value }) => name !== "style" && !name.startsWith("on") && value.trim() !== "",
    ),
  );
  for (const { name, value } of attributes) {
    // A class by each of its names, which are words of the page: as whole names only.
    const parts = name === "class" ? value.split(/\s+/u).filter(Boolean) : [value.trim()];
    // A single character (an option's index `0`) would mask the same number everywhere.
    const hidden = parts.filter(
      (part) => part.length > 1 && shownInChoice(choice, name, part) === MASK,
    );
    for (const one of hidden) {
      chosenAttributes.add(one);
      if (name !== "class") {
        rememberValue(one, false);
      }
    }
  }
}

/** An attribute value outside the options with what it repeats whole of an option chosen masked (`rememberChoice`). */
function withoutChosen(name: string, value: string): string {
  if (chosenAttributes.size === 0 || STATE_ATTRIBUTES.test(name)) {
    return value;
  }
  if (name !== "class") {
    return chosenAttributes.has(value.trim()) ? MASK : value;
  }
  return value
    .split(/\s+/u)
    .filter(Boolean)
    .map((one) => (chosenAttributes.has(one) ? MASK : one))
    .join(" ");
}
