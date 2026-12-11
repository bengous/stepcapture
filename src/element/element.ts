import { isInChoice, shownEchoes } from "../mask/choice.ts";
import {
  hidingRepeats,
  isPasswordField,
  isValueText,
  MASK,
  describesChoice,
  maskRepeats,
  maskTypedText,
  passwordHolders,
  showsRepeat,
  shownContentOf,
  valueTextAround,
} from "../mask/mask.ts";
import { editableText, isEditingHost } from "../recorder/editable.ts";
import { anchorAbove, anchorBefore, nodeTest, textAfter } from "../xpath/anchors.ts";
import { aroundOf } from "../xpath/around.ts";
import { rankXPaths, xpathCandidates } from "../xpath/locators.ts";
import type {
  Candidate,
  LabelMode,
  LocateXPath,
  LocatorFacts,
  RankedXPath,
  Scope,
} from "../xpath/locators.ts";
import { contextOf } from "./context.ts";
import type { Context } from "./context.ts";
import { descriptionOf, isInjected, quoted, shownAttributesOf } from "./describe.ts";
import type { Description } from "./describe.ts";
import { drawnContentOf } from "./drawn-text.ts";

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
export { MASK } from "../mask/mask.ts";
const ATTRIBUTE_LIMIT = 80;
const SCOPE_DEPTH = 6;
// `stepcapture-widget`: the widget the recorder draws in the page (`src/widget/dom.ts`), not the application's.
const DROPPED = "script, style, noscript, template, link, meta, stepcapture-widget";
const SCOPE_HEADINGS: ReadonlySet<string> = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "legend"]);

/**
 * The element's value as the tester left it: a password is masked, a select gives its chosen options' text, an
 * editable element's root its text (`editableText`).
 */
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
    return isPasswordField(element) || maskValues ? MASK : element.value;
  }
  if (isEditingHost(element)) {
    return maskValues ? MASK : editableText(element);
  }
  return null;
}

/**
 * What a structure around the target shows of a field in it: its value as the step keeps it; of another element whose
 * text is a value (an editable element, a combobox or an option built from other elements), its text masked with the
 * mask, else `null`, for it reads as the text it is.
 */
function keptValueOf(field: Element, maskValues: boolean): string | null {
  const value = valueOf(field, maskValues);
  return value === null && maskValues && isValueText(field) ? shownContentOf(field, true) : value;
}

export function stateOf(element: Element, maskValues: boolean): ElementState {
  return {
    text: quoted(drawnContentOf(element, maskValues)).slice(0, 200),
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

/**
 * The nearest ancestor that has a heading or legend as a direct child, within a few levels; with `maskValues`, never a
 * heading of an option's own (`isInChoice`): a group's heading in a `listbox`, a card's heading that labels its option.
 */
export function scopeOf(element: Element, maskValues: boolean): Scope | null {
  let current = element.parentElement;
  for (let depth = 0; current !== null && depth < SCOPE_DEPTH; depth += 1) {
    const heading = [...current.children].find(
      (child) =>
        SCOPE_HEADINGS.has(child.localName) &&
        !child.contains(element) &&
        !(maskValues && isInChoice(child)),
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
    const test = nodeTest(current);
    parts.unshift(same.length > 1 ? `${test}[${String(same.indexOf(current) + 1)}]` : test);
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
  // A label that does not hold the field is tied to it by `for`, the field's `id`: `labels` holds no other.
  return label.contains(element) ? "wrapped" : "for";
}

/** Never the text of an element inside it: a combobox's is its value. */
function labelledByOf(element: Element, maskValues: boolean): LocatorFacts["labelledBy"] {
  for (const id of (element.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u)) {
    // oxlint-disable-next-line unicorn/prefer-query-selector -- an id is not always a CSS identifier (`1st`).
    const one = id === "" ? null : element.ownerDocument.getElementById(id);
    // With the mask, never a label whose text is a value: what labels an option outside it names the option.
    const value = maskValues && one !== null && valueTextAround(one) !== null;
    const text = one === null || value || element.contains(one) ? "" : quoted(one.textContent);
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
    tag: nodeTest(element),
    attributes: shownAttributesOf(element, maskValues),
    role: description.role,
    label: description.label,
    labelMode: labelModeOf(element),
    labelledBy: labelledByOf(element, maskValues),
    text: quoted(shownContentOf(element, maskValues)),
    leaf: element.childElementCount === 0,
    scope: scopeOf(element, maskValues),
    around: aroundOf(element, maskValues),
    anchor: anchorAbove(element, maskValues),
    before: anchorBefore(element, maskValues),
    after: textAfter(
      element,
      description.label !== "" ||
        element.hasAttribute("aria-label") ||
        element.hasAttribute("aria-labelledby"),
    ),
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

/** Cleans the attributes of `node`, a copy of `original`, which says what the page knows of it: where it sits. */
function cleanAttributes(
  node: Element,
  original: Element,
  maskValues: boolean,
  secret: boolean,
): void {
  const shown = shownEchoes(original, maskValues, secret);
  for (const { name, value } of Array.from(node.attributes)) {
    if (name === "style" || name.startsWith("on") || isInjected(name)) {
      node.removeAttribute(name);
      continue;
    }
    const kept = shown([name, value]);
    const cut = kept.length > ATTRIBUTE_LIMIT ? `${kept.slice(0, ATTRIBUTE_LIMIT)}…` : kept;
    if (cut !== value) {
      node.setAttribute(name, cut);
    }
  }
}

/**
 * A copy of `element` an agent can read: no scripts, styles, SVG drawing or handlers, long values cut, what repeats a
 * password masked, and with `maskValues` what repeats any typed value and the text typed in a text area or an editable
 * element. The node `marked` inside it, when given, carries `data-stepcapture-target`.
 */
export function cleanedHtml(element: Element, marked: Element | null, maskValues: boolean): string {
  const copy = element.cloneNode(true);
  if (!(copy instanceof Element)) {
    throw new TypeError("An element cloned to something else.");
  }
  // What the page knows of a node and its copy does not: a password field the page now shows, a shadow root.
  // Where a node sits, which says whether it is in an option and among which others, is the original's.
  const holders = passwordHolders(element);
  const copies = [copy, ...copy.querySelectorAll("*")];
  const originals = new Map<Element, Element>();
  for (const [index, node] of [element, ...element.querySelectorAll("*")].entries()) {
    const twin = copies[index];
    if (twin !== undefined) {
      originals.set(twin, node);
    }
  }
  const secrets = new Set(
    [...originals].flatMap(([twin, node]) => (holders.has(node) ? [twin] : [])),
  );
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
    cleanAttributes(node, originals.get(node) ?? node, maskValues, secrets.has(node));
  }
  if (maskValues) {
    maskTypedText(copy, valueTextAround(element) !== null);
    // What labels or describes an option outside it names that option, as its text does.
    for (const [twin, node] of originals) {
      if (describesChoice(node)) {
        maskTypedText(twin, true);
      }
    }
  }
  maskRepeats(copy);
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

/**
 * The candidates that name nothing masked: one built on a masked text or attribute would find nothing, and one built
 * on a value the page repeats would say it. The absolute path holds no text and stays.
 */
function unmaskedCandidates(candidates: readonly Candidate[]): Candidate[] {
  return candidates.filter(({ xpath }) => !xpath.includes(MASK) && !showsRepeat(xpath));
}

/**
 * The step's target. With `maskValues`, every text it holds, read from the page, has the values the tester typed or
 * chose masked wherever the page shows them again (`hidingRepeats`); the passwords whatever `maskValues`.
 */
export function targetOf(element: Element, locate: LocateXPath, maskValues: boolean): Target {
  return hidingRepeats(maskValues, () => {
    const description = descriptionOf(element, maskValues);
    const candidates = xpathCandidates(locatorFacts(element, description, maskValues));
    return {
      description,
      xpaths: rankXPaths(unmaskedCandidates(candidates), locate),
      block: contextBlock(element, maskValues),
      context: contextOf(element, (field) => keptValueOf(field, maskValues), maskValues),
      state: stateOf(element, maskValues),
    };
  });
}
