import { aroundOf } from "./around.ts";
import { contextOf } from "./context.ts";
import type { Context } from "./context.ts";
import { descriptionOf, isInjected, quoted, shownAttributesOf } from "./describe.ts";
import type { Description } from "./describe.ts";
import { rankXPaths, xpathCandidates } from "./locators.ts";
import type { CountXPath, LabelMode, LocatorFacts, RankedXPath, Scope } from "./locators.ts";
import { MASK, masksEchoes, maskTextAreas, shownContentOf, shownValue } from "./mask.ts";

export interface Block {
  readonly container: string;
  readonly html: string;
}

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

export const BLOCK_LIMIT = 2000;
export { MASK } from "./mask.ts";
const ATTRIBUTE_LIMIT = 80;
const SCOPE_DEPTH = 6;
const DROPPED = "script, style, noscript, template, link, meta";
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
    text: quoted(shownContentOf(element, maskValues)).slice(0, 200),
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

export function locatorFacts(
  element: Element,
  description: Description,
  maskValues: boolean,
): LocatorFacts {
  return {
    tag: element.localName,
    attributes: shownAttributesOf(element, maskValues),
    role: description.role,
    label: description.label,
    labelMode: labelModeOf(element),
    labelledBy: labelledByOf(element),
    text: quoted(shownContentOf(element, maskValues)),
    leaf: element.childElementCount === 0,
    scope: scopeOf(element),
    around: aroundOf(element),
    path: absolutePath(element),
  };
}

/** The node of `copy` that sits where `marked` sits in `element`, `copy` being a deep clone of `element`. */
function sameNodeIn(copy: Element, element: Element, marked: Element): Element {
  const route: number[] = [];
  for (
    let current = marked;
    current !== element && current.parentElement !== null;
    current = current.parentElement
  ) {
    route.unshift([...current.parentElement.children].indexOf(current));
  }
  let target = copy;
  for (const index of route) {
    target = target.children[index] ?? target;
  }
  return target;
}

function cleanAttributes(node: Element, maskValues: boolean): void {
  const masks = masksEchoes(node, maskValues);
  for (const { name, value } of Array.from(node.attributes)) {
    if (name === "style" || name.startsWith("on") || isInjected(name)) {
      node.removeAttribute(name);
    } else if (shownValue([name, value], masks) !== value) {
      node.setAttribute(name, MASK);
    } else if (value.length > ATTRIBUTE_LIMIT) {
      node.setAttribute(name, `${value.slice(0, ATTRIBUTE_LIMIT)}…`);
    }
  }
}

/**
 * A copy of `element` an agent can read: no scripts, styles, SVG drawing or handlers, long values cut, what repeats a
 * password masked, and with `maskValues` what repeats any typed value. The node `marked` inside it, when given, carries
 * `data-stepcapture-target`.
 */
export function cleanedHtml(element: Element, marked: Element | null, maskValues: boolean): string {
  const copy = element.cloneNode(true);
  if (!(copy instanceof Element)) {
    throw new TypeError("An element cloned to something else.");
  }
  if (marked !== null) {
    sameNodeIn(copy, element, marked).setAttribute("data-stepcapture-target", "");
  }
  for (const dropped of copy.querySelectorAll(DROPPED)) {
    dropped.remove();
  }
  for (const svg of [copy, ...copy.querySelectorAll("svg")].filter(
    (node) => node.localName === "svg",
  )) {
    svg.replaceChildren();
  }
  for (const node of [copy, ...copy.querySelectorAll("*")]) {
    cleanAttributes(node, maskValues);
  }
  if (maskValues) {
    maskTextAreas(copy);
  }
  return copy.outerHTML.replaceAll(/>\s+</gu, "><").replaceAll(/\s{2,}/gu, " ");
}

/** The largest ancestor of `element` whose cleaned HTML fits the limit, with `element` marked inside it. */
export function contextBlock(element: Element, maskValues: boolean): Block {
  let container = element;
  let html = cleanedHtml(element, element, maskValues);
  for (
    let parent = element.parentElement;
    parent !== null && parent.localName !== "body" && parent.localName !== "html";
    parent = parent.parentElement
  ) {
    if (parent.outerHTML.length > BLOCK_LIMIT * 10) {
      break;
    }
    const wider = cleanedHtml(parent, element, maskValues);
    if (wider.length > BLOCK_LIMIT) {
      break;
    }
    container = parent;
    html = wider;
  }
  if (html.length > BLOCK_LIMIT) {
    html = `${html.slice(0, BLOCK_LIMIT)}…`;
  }
  return { container: descriptionOf(container, maskValues).openingTag, html };
}

export function targetOf(element: Element, count: CountXPath, maskValues: boolean): Target {
  const description = descriptionOf(element, maskValues);
  return {
    description,
    xpaths: rankXPaths(xpathCandidates(locatorFacts(element, description, maskValues)), count),
    block: contextBlock(element, maskValues),
    context: contextOf(element, (field) => valueOf(field, maskValues)),
    state: stateOf(element, maskValues),
  };
}
