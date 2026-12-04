import { aroundOf } from "./around.ts";
import { contextOf } from "./context.ts";
import type { Context } from "./context.ts";
import { attributesOf, descriptionOf, MASK, quoted } from "./describe.ts";
import type { Description } from "./describe.ts";
import { cardBlock, contextBlock } from "./dom-copy.ts";
import type { Block } from "./dom-copy.ts";
import { rankXPaths, xpathCandidates } from "./locators.ts";
import type { CountXPath, LabelMode, LocatorFacts, RankedXPath, Scope } from "./locators.ts";

export interface ElementState {
  readonly text: string;
  readonly value: string | null;
  readonly checked: boolean | null;
  readonly disabled: boolean;
  readonly visible: boolean;
}

export interface Target {
  readonly description: Description;
  readonly xpaths: readonly RankedXPath[];
  readonly block: Block;
  readonly context: readonly Context[];
  readonly state: ElementState;
}

export { MASK } from "./describe.ts";
const ATTRIBUTE_LIMIT = 80;
const SCOPE_DEPTH = 6;
const SCOPE_HEADINGS: ReadonlySet<string> = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "legend"]);

function isPassword(element: Element): boolean {
  return element instanceof HTMLInputElement && element.type === "password";
}

/** The element's value as the tester left it: a password is masked, a select gives its chosen options' text. */
export function valueOf(element: Element, maskValues: boolean): string | null {
  if (element instanceof HTMLSelectElement) {
    const chosen = Array.from(element.selectedOptions, (option) => quoted(option.text)).join(", ");
    return maskValues ? MASK : chosen;
  }
  if (
    element instanceof HTMLInputElement &&
    (element.type === "checkbox" || element.type === "radio")
  ) {
    return null;
  }
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return isPassword(element) || maskValues ? MASK : element.value;
  }
  return null;
}

export function stateOf(element: Element, maskValues: boolean): ElementState {
  return {
    text: quoted(element.textContent).slice(0, 200),
    value: valueOf(element, maskValues),
    checked:
      element instanceof HTMLInputElement &&
      (element.type === "checkbox" || element.type === "radio")
        ? element.checked
        : null,
    disabled: element.matches(":disabled") || element.getAttribute("aria-disabled") === "true",
    visible: element.checkVisibility(),
  };
}

/** The nearest ancestor that has a heading or legend as a direct child, within a few levels. */
export function scopeOf(element: Element): Scope | null {
  let current = element.parentElement;
  for (let depth = 0; current !== null && depth < SCOPE_DEPTH; depth += 1) {
    const heading = [...current.children].find(
      (child) => SCOPE_HEADINGS.has(child.localName) && !child.contains(element),
    );
    const text = heading === undefined ? "" : quoted(heading.textContent);
    if (heading !== undefined && text !== "" && text.length <= 80) {
      return { tag: current.localName, headingTag: heading.localName, headingText: text };
    }
    current = current.parentElement;
  }
  return null;
}

/** The element's absolute path from the root, indexed among siblings of the same tag: the last resort locator. */
export function absolutePath(element: Element): string {
  const parts: string[] = [];
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    const tag = current.localName;
    const parent = current.parentElement;
    const same =
      parent === null ? [] : [...parent.children].filter((child) => child.localName === tag);
    parts.unshift(same.length > 1 ? `${tag}[${String(same.indexOf(current) + 1)}]` : tag);
  }
  return `/${parts.join("/")}`;
}

function labelModeOf(element: Element): LabelMode | null {
  const labels =
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
      ? [...(element.labels ?? [])]
      : [];
  const [label] = labels;
  if (label === undefined) {
    return null;
  }
  if (label.contains(element)) {
    return "wrapped";
  }
  return label.htmlFor !== "" && element.id !== "" ? "for" : "sibling";
}

/** Never the text of an element inside it: a combobox's is its value. */
function labelledByOf(element: Element): LocatorFacts["labelledBy"] {
  for (const id of (element.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u)) {
    // oxlint-disable-next-line unicorn/prefer-query-selector -- an id is not always a CSS identifier (`1st`).
    const one = id === "" ? null : element.ownerDocument.getElementById(id);
    const text = one === null || element.contains(one) ? "" : quoted(one.textContent);
    if (one !== null && text !== "" && text.length <= ATTRIBUTE_LIMIT) {
      return { tag: one.localName, text };
    }
  }
  return null;
}

export function locatorFacts(element: Element, description: Description): LocatorFacts {
  return {
    tag: element.localName,
    attributes: attributesOf(element),
    role: description.role,
    label: description.label,
    labelMode: labelModeOf(element),
    labelledBy: labelledByOf(element),
    text: quoted(element.textContent),
    leaf: element.childElementCount === 0,
    scope: scopeOf(element),
    around: aroundOf(element),
    path: absolutePath(element),
  };
}

/** An element as its card holds it: a step's target, with the card's block. */
export function cardTargetOf(element: Element, count: CountXPath, maskValues: boolean): Target {
  return targetOf(element, count, maskValues, cardBlock(element));
}

export function targetOf(
  element: Element,
  count: CountXPath,
  maskValues: boolean,
  block = contextBlock(element),
): Target {
  const description = descriptionOf(element);
  return {
    description,
    xpaths: rankXPaths(xpathCandidates(locatorFacts(element, description)), count),
    block,
    context: contextOf(element, (field) => valueOf(field, maskValues)),
    state: stateOf(element, maskValues),
  };
}
