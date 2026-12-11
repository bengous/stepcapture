// The options of a select built from other elements (`role="option"`), as MUI and Angular Material build theirs, and
// what names one of them outside it: the mask hides their text as a value (`isValueText` in `src/mask/mask.ts`), and what
// says which option it is (`src/mask/choice.ts`).

export function roleOf(element: Element): string {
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

/** The list `element` sits in: the nearest `listbox` around it; `null` for none. */
export function listAround(element: Element): Element | null {
  for (let current = element.parentElement; current !== null; current = current.parentElement) {
    if (roleOf(current) === "listbox") {
      return current;
    }
  }
  return null;
}

// What a list's part for one option never holds beside it: a part of the page around the list (a heading, a control, a
// link, another list). Climbing past one of them, a lone option's "list" was a whole section, and its title, the
// button after it and every XPath through it were masked.
const AROUND_OPTION =
  'h1, h2, h3, h4, h5, h6, [role="heading"], button, input, select, textarea, a[href], label, [role="button"], [role="combobox"], [role="listbox"], [role="textbox"]';
// How far a list may be above its option when no `listbox` marks it.
const LOOSE_DEPTH = 6;

/** Whether `element` holds an option other than `option`, its own options and those around it left out. */
function holdsOtherOption(element: Element, option: Element): boolean {
  return Array.from(element.querySelectorAll("[role]")).some(
    (one) => isChoice(one) && !option.contains(one) && !one.contains(option),
  );
}

const looseByReading = new WeakMap<object, WeakMap<Element, Element | null>>();

const HEADINGS = 'h1, h2, h3, h4, h5, h6, [role="heading"]';

/**
 * The card `option` sits in and names as what labels or describes it (`aria-labelledby` on the card's `id`), within
 * `LOOSE_DEPTH` elements: its heading is the option's title, not a part of the page around a
 * list. `null` for none.
 */
function ownCard(option: Element): Element | null {
  const named = new Set(
    REFERENCES.flatMap((name) => (option.getAttribute(name) ?? "").split(/\s+/u)).filter(
      (id) => id !== "",
    ),
  );
  if (named.size === 0) {
    return null;
  }
  let current = option.parentElement;
  for (let depth = 0; current !== null && depth < LOOSE_DEPTH; depth += 1) {
    if (current.id !== "" && named.has(current.id)) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

/**
 * The list of `option` when no `listbox` holds it: the nearest element around it that holds another option
 * (`<div class="menu"><div data-airport="…"><div role="option">`), climbing at most `LOOSE_DEPTH` elements and only
 * through elements that hold nothing of the page around a list beside the option (`AROUND_OPTION`), but for the heading
 * of the option's own card (`ownCard`), which names that option. `null` for an
 * option in a `listbox`, or with no other option close enough: it is then alone in its list.
 */
export function looseListOf(option: Element, reading: object | null): Element | null {
  const cache = reading === null ? null : (looseByReading.get(reading) ?? new WeakMap());
  if (reading !== null && cache !== null) {
    looseByReading.set(reading, cache);
  }
  const known = cache?.get(option);
  if (known !== undefined) {
    return known;
  }
  let found: Element | null = null;
  const card = ownCard(option);
  // An option in a `listbox` has its list: one beside it is another list.
  let current = listAround(option) === null ? option.parentElement : null;
  for (let depth = 0; current !== null && depth < LOOSE_DEPTH; depth += 1) {
    if (holdsOtherOption(current, option)) {
      found = current;
      break;
    }
    if (
      Array.from(current.querySelectorAll(AROUND_OPTION)).some(
        (one) => !option.contains(one) && !(card?.contains(one) === true && one.matches(HEADINGS)),
      )
    ) {
      break;
    }
    current = current.parentElement;
  }
  cache?.set(option, found);
  return found;
}

/** The list of `option`: the nearest `listbox`, else the nearest element that holds another option (`looseListOf`). */
function listOf(option: Element, reading: object | null): Element | null {
  return listAround(option) ?? looseListOf(option, reading);
}

/**
 * Whether `element` holds an option of `option`'s own list other than `option`: a panel that labels the whole list
 * does, a card that holds its option with another list's options (a quantity, a size) does not.
 */
function holdsPeer(element: Element, option: Element, reading: object | null): boolean {
  const list = listOf(option, reading);
  return (
    list !== null &&
    Array.from(element.querySelectorAll("[role]")).some(
      (one) =>
        isChoice(one) &&
        !option.contains(one) &&
        !one.contains(option) &&
        listOf(one, reading) === list,
    )
  );
}

/** Whether `option` has another option in its list (`listAround`, `looseListOf`): it can be named by elimination. */
function hasPeers(option: Element, reading: object | null): boolean {
  const list = listAround(option) ?? looseListOf(option, reading);
  return list !== null && holdsOtherOption(list, option);
}

// The attributes by which an option names another element as what labels or describes it, by its `id`.
const REFERENCES = ["aria-labelledby", "aria-describedby", "aria-details"] as const;

/** A document's or a shadow root's options, and the option each id one of them alone references names. */
interface OptionsOf {
  readonly options: readonly Element[];
  readonly referenced: ReadonlyMap<string, Element>;
}

const optionsByReading = new WeakMap<object, WeakMap<Node, OptionsOf>>();

/** The document or shadow root `element` sits in; `null` for a copy of a part of the page. */
function rootOf(element: Element): Document | ShadowRoot | null {
  const root = element.getRootNode();
  // By its type: a frame of the same origin, read by its parent, has a `Document` of its own.
  return root.nodeType === Node.DOCUMENT_NODE || root.nodeType === Node.DOCUMENT_FRAGMENT_NODE
    ? (root as Document | ShadowRoot)
    : null;
}

/**
 * The options of the document or shadow root `element` sits in, worked out once for a `reading` of the page during
 * which it does not change (`hidingRepeats` in `src/mask/mask.ts`), or each time without one.
 */
function optionsOf(element: Element, reading: object | null): OptionsOf | null {
  const root = rootOf(element);
  if (root === null) {
    return null;
  }
  const cache =
    reading === null ? null : (optionsByReading.get(reading) ?? new WeakMap<Node, OptionsOf>());
  if (reading !== null && cache !== null) {
    optionsByReading.set(reading, cache);
  }
  const known = cache?.get(root);
  if (known !== undefined) {
    return known;
  }
  const options = Array.from(root.querySelectorAll("[role]")).filter((one) => isChoice(one));
  const referencing = new Map<string, Element[]>();
  for (const option of options) {
    for (const name of REFERENCES) {
      for (const id of new Set((option.getAttribute(name) ?? "").split(/\s+/u))) {
        if (id !== "") {
          referencing.set(id, [...(referencing.get(id) ?? []), option]);
        }
      }
    }
  }
  // An id that several options reference (a hint shared by the list) says nothing of one of them, and what an option
  // alone in its list references names it no more than its own text, which is masked: a section's title it is labelled
  // by stays readable.
  const referenced = new Map(
    [...referencing].flatMap(([id, [option, ...others]]) =>
      option === undefined || others.length > 0 || !hasPeers(option, reading)
        ? []
        : [[id, option] as const],
    ),
  );
  const found = { options, referenced };
  cache?.set(root, found);
  return found;
}

/** The options built from other elements of the document or shadow root `element` sits in (`isChoice`). */
export function optionsAt(element: Element, reading: object | null): readonly Element[] {
  return optionsOf(element, reading)?.options ?? [];
}

/**
 * The element that `element` is or sits in that one option, among others in its list, names as what labels or
 * describes it (`aria-describedby`), with that option: it says which option it is (`<span id="desc-bmv">About Bramvale</span>`
 * beside the list), but for one that holds other options of its list with it (`holdsPeer`). Only an element with an id is looked for,
 * the page's own element, not a copy.
 */
export function describedAround(
  element: Element,
  reading: object | null,
): { readonly described: Element; readonly option: Element } | null {
  // With no id on it or above it, nothing names it: the page's options are not read.
  let current: Element | null = element;
  while (current !== null && current.id === "") {
    current = current.parentElement;
  }
  if (current === null) {
    return null;
  }
  const referenced = optionsOf(current, reading)?.referenced;
  if (referenced === undefined || referenced.size === 0) {
    return null;
  }
  for (; current !== null; current = current.parentElement) {
    const option: Element | undefined = current.id === "" ? undefined : referenced.get(current.id);
    // A panel that holds the option with others of its list names the list, as a section's title does: the options
    // are masked in it, and what else it holds is the page's. A card that holds the option alone is the option's.
    if (
      option !== undefined &&
      !(current.contains(option) && holdsPeer(current, option, reading))
    ) {
      return { described: current, option };
    }
  }
  return null;
}
