// The options of a select built from other elements (`role="option"`), as MUI and Angular Material build theirs, and
// what names one of them outside it: the mask hides their text as a value (`isValueText` in `src/mask.ts`), and what
// says which option it is (`src/choice.ts`).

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
 * which it does not change (`hidingRepeats` in `src/mask.ts`), or each time without one.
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
  // An id that several options reference (a hint shared by the list) says nothing of one of them.
  const referenced = new Map(
    [...referencing].flatMap(([id, [option, ...others]]) =>
      option === undefined || others.length > 0 ? [] : [[id, option] as const],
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
 * The element that `element` is or sits in that one option names as what labels or describes it
 * (`aria-describedby`), with that option: it says which option it is (`<span id="desc-bmv">About Bramvale</span>`
 * beside the list). Only an element with an id is looked for, the page's own element, not a copy.
 */
export function describedAround(
  element: Element,
  reading: object | null,
): { readonly described: Element; readonly option: Element } | null {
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
    if (option !== undefined) {
      return { described: current, option };
    }
  }
  return null;
}
