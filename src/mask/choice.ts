// What the mask shows of an attribute (`shownEchoes`): what repeats a typed value, and inside an option built from
// other elements whatever says which option it is (`shownInChoice`), the options around the chosen one included, so
// that they do not name it by elimination, and the groups of options in a `listbox`; then, elsewhere in the page, what repeats the attributes of an option chosen
// (`rememberChoice`).
import type { Attribute } from "../element/describe.ts";
import {
  choiceAround,
  currentReading,
  holdsPassword,
  isChoice,
  isEcho,
  isTypedInput,
  MASK,
  rememberValue,
  withoutRepeats,
} from "./mask.ts";
import { describedAround, listAround, looseListOf, optionsAt } from "./option-list.ts";

// The spaces that separate the names of a class, as HTML reads them: `\s` also holds U+FEFF, which draws nothing and
// which the fold drops, so that a value written with it inside a class would be cut in two and no longer found.
const HTML_SPACES = /[\t\n\f\r ]+/u;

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
  const choice = maskValues ? listPartOf(element) : null;
  return ([name, value]) => {
    if (value === "") {
      return value;
    }
    if (isEcho(name) && (secret || (maskValues && (name !== "value" || typedValue)))) {
      return MASK;
    }
    if (choice !== null) {
      return withoutRepeats(
        choice.group
          ? shownInGroup(choice.list, name, value)
          : shownInChoice(choice.list, name, value),
      );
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

function optionsIn(element: Element): Element[] {
  return [element, ...element.querySelectorAll("[role]")].filter((one) => isChoice(one));
}

/**
 * The part of `list` that is `option`'s alone: the option and what wraps it up to the first element that holds another
 * option (`<div data-airport="…"><div role="option">…</div></div>`).
 */
function unitOf(option: Element, list: Element): Element {
  let unit = option;
  for (
    let current = option.parentElement;
    current !== null && current !== list && optionsIn(current).length === 1;
    current = current.parentElement
  ) {
    unit = current;
  }
  return unit;
}

/**
 * The list of options `element` sits in when no `listbox` holds them (`looseListOf` in `src/mask/option-list.ts`), for the
 * option it is, sits in or wraps alone; `null` for an option alone, or for an element of no option.
 */
function looseListAround(element: Element): Element | null {
  const reading = currentReading() ?? ownReading;
  const options = optionsAt(element, reading);
  if (options.length === 0) {
    return null;
  }
  const inside = options.filter((one) => element.contains(one));
  const option: Element | undefined =
    choiceAround(element) ?? (inside.length === 1 ? inside[0] : undefined);
  const list = option === undefined ? null : looseListOf(option, reading);
  return list !== null && list !== element && list.contains(element) ? list : null;
}

/**
 * The option's part of a list (`unitOf`) that `element` is or sits in, with the list: the nearest `listbox` around it,
 * else the nearest element that holds another option close to it (`looseListAround`); the option alone and its parent for an option
 * alone outside a `listbox`; what labels or describes an option, outside it, with that option's list
 * (`describedAround`); `null` for an element of no option.
 */
function choiceUnit(element: Element): { readonly unit: Element; readonly list: Element } | null {
  const list = listAround(element) ?? looseListAround(element);
  if (list === null) {
    const option = choiceAround(element);
    if (option !== null) {
      return { unit: option, list: option.parentElement ?? option };
    }
    const found = describedAround(element, currentReading() ?? ownReading);
    const around = found === null ? null : choiceUnit(found.option);
    return found === null || around === null ? null : { unit: found.described, list: around.list };
  }
  let unit: Element | null = null;
  for (
    let current: Element | null = element;
    current !== null && current !== list;
    current = current.parentElement
  ) {
    // An option, or an element in one, is its part whatever options it holds (a list nested in an option).
    if (choiceAround(current) !== null) {
      unit = current;
      continue;
    }
    const count = optionsIn(current).length;
    if (count > 1) {
      break;
    }
    if (count === 1) {
      unit = current;
    }
  }
  if (unit === null) {
    const found = describedAround(element, currentReading() ?? ownReading);
    const around = found === null ? null : choiceUnit(found.option);
    return found === null || around === null ? null : { unit: found.described, list: around.list };
  }
  return { unit, list };
}

/**
 * The part of a list of options that `element` is or sits in (`choiceUnit`), else, for an element in a `listbox` around
 * its options (a group of them, its heading), that element, with the list: in a list grouped by first letter, by
 * country or by category, a group names a part of the option chosen in it.
 */
function listPartOf(
  element: Element,
): { readonly unit: Element; readonly list: Element; readonly group: boolean } | null {
  const found = choiceUnit(element);
  if (found !== null) {
    return { ...found, group: false };
  }
  const list = listAround(element);
  return list === null ? null : { unit: element, list, group: true };
}

/**
 * Whether `element` is an option built from other elements, sits in one or wraps one alone in its list, or sits in a
 * `listbox` around its options, as a group's heading does (`listPartOf`).
 */
export function isInChoice(element: Element): boolean {
  return listPartOf(element) !== null;
}

/** An attribute value's shape, its numbers left out, under its name: `id`, `mat-option-#`. */
function slotOf(name: string, value: string): string {
  return `${name}\u0000${value.replaceAll(/\d+/gu, "#")}`;
}

/**
 * Each value `unit` and the elements in it carry, a class by its names, by its shape, with the numbers in it; with
 * `outsideOptions`, those outside the options only.
 */
function slotsOf(unit: Element, outsideOptions = false): Map<string, number[][]> {
  const slots = new Map<string, number[][]>();
  for (const node of [unit, ...unit.querySelectorAll("*")]) {
    if (outsideOptions && choiceAround(node) !== null) {
      continue;
    }
    for (const { name, value } of Array.from(node.attributes)) {
      if (STATE_ATTRIBUTES.test(name)) {
        continue;
      }
      for (const one of name === "class" ? value.split(HTML_SPACES).filter(Boolean) : [value]) {
        const slot = slotOf(name, one);
        const numbers = Array.from(one.matchAll(/\d+/gu), (match) => Number(match[0]));
        slots.set(slot, [...(slots.get(slot) ?? []), numbers]);
      }
    }
  }
  return slots;
}

/**
 * Whether the numbers at one place of a value say nothing of the option: the same in every option, or each option's
 * own place in the list, counted from 0 or from 1 (`react-select-3-option-2`). Any other number, even one that grows
 * by one from option to option (`year-1987`, `data-value="22"`), may be the value itself.
 */
function placeOnly(numbers: readonly number[]): boolean {
  const [first = 0] = numbers;
  return (
    numbers.every((number) => number === first) ||
    [0, 1].some((base) => numbers.every((number, index) => number === index + base))
  );
}

/**
 * The values that every option's part of `list` carries (`unitOf`), by their shape (`slotOf`): the same in each, or
 * but for a number that is the option's place (`placeOnly`). None with a single option: nothing then tells what names
 * it from what names the list.
 */
function sharedIn(list: Element): ReadonlySet<string> {
  const cache = sharedCache();
  const known = cache?.get(list);
  if (known !== undefined) {
    return known;
  }
  const units = optionsIn(list)
    .filter((option) => option !== list)
    .map((option) => unitOf(option, list));
  const found = sharedBy(units.map((unit) => slotsOf(unit)));
  cache?.set(list, found);
  return found;
}

/** The values every unit carries, by their shape (`slotsOf`), the same or but for a place (`placeOnly`). */
function sharedBy(units: readonly Map<string, number[][]>[]): Set<string> {
  const found = new Set<string>();
  const [first, ...others] = units;
  if (first !== undefined && others.length > 0) {
    for (const [slot, places] of first) {
      const each = others.map((slots) => slots.get(slot));
      const all = [places, ...each];
      if (
        each.every((one) => one?.length === places.length) &&
        places.every((numbers, place) =>
          numbers.every((_, index) => placeOnly(all.map((one) => one?.[place]?.[index] ?? -1))),
        )
      ) {
        found.add(slot);
      }
    }
  }
  return found;
}

// What every group of a list carries outside its options (`groupsSharedIn`), by the list, for one reading.
const groupsByReading = new WeakMap<object, WeakMap<Element, ReadonlySet<string>>>();

/**
 * The values that every group of options of `list`, a child of it that is not an option, carries outside its options,
 * by their shape (`slotOf`): a class every group has (`MuiAutocomplete-group`), an id numbered by the group's place.
 * None with a single group, as for a single option.
 */
function groupsSharedIn(list: Element): ReadonlySet<string> {
  const now = currentReading() ?? ownReading;
  const cache = now === null ? null : (groupsByReading.get(now) ?? new WeakMap());
  if (now !== null && cache !== null) {
    groupsByReading.set(now, cache);
  }
  const known = cache?.get(list);
  if (known !== undefined) {
    return known;
  }
  const groups = [...list.children].filter((child) => !isChoice(child));
  const found = sharedBy(groups.map((group) => slotsOf(group, true)));
  cache?.set(list, found);
  return found;
}

/**
 * What to show of an attribute of an option built from other elements, of an element in one or of one that wraps it
 * alone in its list, with the mask (`list` is the option's list): what says its state or its place, and what every
 * option of the list carries; any other value is masked, a class by each of its names. A code, a link, an image's
 * `alt` would otherwise name the choice, and the same of every option around it, by elimination.
 */
function shownInChoice(list: Element, name: string, value: string): string {
  return shownBy(sharedIn(list), name, value);
}

/**
 * What to show of an attribute of an element in a `listbox` around its options, a group of them or its heading, with
 * the mask: what every option or every group of the list carries, and what says a state; any other value is masked,
 * as an option's: a group's `aria-label` or `data-group` names a part of the option chosen in it.
 */
function shownInGroup(list: Element, name: string, value: string): string {
  return shownBy(new Set([...sharedIn(list), ...groupsSharedIn(list)]), name, value);
}

function shownBy(kept: ReadonlySet<string>, name: string, value: string): string {
  if (STATE_ATTRIBUTES.test(name)) {
    return value;
  }
  if (name !== "class") {
    return kept.has(slotOf(name, value)) ? value : MASK;
  }
  return value
    .split(HTML_SPACES)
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
  const found = named === null ? null : choiceUnit(named);
  return found === null ? id : shownInChoice(found.list, "id", id);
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
  const found = choiceUnit(choice);
  try {
    if (found !== null) {
      rememberChoiceIn(found.unit, found.list);
    }
  } finally {
    ownReading = outer;
  }
}

function rememberChoiceIn(unit: Element, list: Element): void {
  rememberValue(unit.textContent, false);
  const walker = unit.ownerDocument.createTreeWalker(unit, NodeFilter.SHOW_TEXT);
  while (walker.nextNode() !== null) {
    rememberValue(walker.currentNode.textContent ?? "", false);
  }
  const attributes = [unit, ...unit.querySelectorAll("*")].flatMap((node) =>
    Array.from(node.attributes).filter(
      ({ name, value }) => name !== "style" && !name.startsWith("on") && value.trim() !== "",
    ),
  );
  for (const { name, value } of attributes) {
    // A class by each of its names, which are words of the page: as whole names only.
    const parts = name === "class" ? value.split(HTML_SPACES).filter(Boolean) : [value.trim()];
    // A single character (an option's index `0`) would mask the same number everywhere.
    const hidden = parts.filter(
      (part) => part.length > 1 && shownInChoice(list, name, part) === MASK,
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
  const names = value.split(HTML_SPACES).filter(Boolean);
  // A class that names no option chosen is left as the page wrote it.
  return names.some((one) => chosenAttributes.has(one))
    ? names.map((one) => (chosenAttributes.has(one) ? MASK : one)).join(" ")
    : value;
}
