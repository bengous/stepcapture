import { quoted } from "../element/describe.ts";
// What names an element by its surroundings when its own attributes and text are shared, for `src/xpath/locators.ts`: the
// nearest ancestor, and the nearest element before it, that a stable attribute names (a table by its `id`, the field
// a repeated button follows), and the text right after a box that has no label.
import { shownEchoes } from "../mask/choice.ts";
import { MASK } from "../mask/mask.ts";
import { isGeneratedId, TEST_ATTRIBUTES } from "./locators.ts";
import type { Anchor } from "./locators.ts";

const ATTRIBUTE_LIMIT = 80;
const ANCHOR_DEPTH = 64;
const BEFORE_ELEMENTS = 200;
const AFTER_LIMIT = 80;
const CONTROLS = "input, select, textarea, button";

const XHTML = "http://www.w3.org/1999/xhtml";

/**
 * The XPath node test that finds `element` by its tag: its name for an HTML element, by its local name for one in
 * another namespace (an icon's `svg` and `path`), which a bare name does not find in an HTML document.
 */
export function nodeTest(element: Element): string {
  return element.namespaceURI === XHTML || element.namespaceURI === null
    ? element.localName
    : `*[local-name()='${element.localName}']`;
}

/**
 * The test attribute, else the `id` that does not look generated, by which `element` can be found; never one that shows
 * a masked value (`shownEchoes`): a value the page repeats, the code of an option.
 */
function anchorOf(element: Element, maskValues: boolean): Anchor | null {
  const shown = shownEchoes(element, maskValues, false);
  for (const name of [...TEST_ATTRIBUTES, "id"]) {
    const raw = element.getAttribute(name)?.trim() ?? "";
    const value = shown([name, raw]);
    if (
      raw !== "" &&
      !value.includes(MASK) &&
      value.length <= ATTRIBUTE_LIMIT &&
      (name !== "id" || !isGeneratedId(raw))
    ) {
      return { tag: nodeTest(element), name, value };
    }
  }
  return null;
}

/** The nearest ancestor of `element` that an anchor names. */
export function anchorAbove(element: Element, maskValues: boolean): Anchor | null {
  let current = element.parentElement;
  for (let depth = 0; current !== null && depth < ANCHOR_DEPTH; depth += 1) {
    const anchor = current.localName === "body" ? null : anchorOf(current, maskValues);
    if (anchor !== null) {
      return anchor;
    }
    current = current.parentElement;
  }
  return null;
}

/** The nearest element before `element` in the document, not one of its ancestors, that an anchor names. */
export function anchorBefore(element: Element, maskValues: boolean): Anchor | null {
  // Document order backwards: the previous sibling's deepest last descendant, else the parent.
  let node: Element | null = element;
  for (let seen = 0; node !== null && seen < BEFORE_ELEMENTS; seen += 1) {
    const previous: Element | null = node.previousElementSibling;
    if (previous === null) {
      node = node.parentElement;
    } else {
      node = previous;
      while (node.lastElementChild !== null) {
        node = node.lastElementChild;
      }
    }
    // An ancestor holds the element: `following::` would not find it after.
    const anchor = node === null || node.contains(element) ? null : anchorOf(node, maskValues);
    if (anchor !== null) {
      return anchor;
    }
  }
  return null;
}

/**
 * The text right after a box or a radio button that has no label (`<input type="checkbox"> checkbox 1`): its first
 * sibling that is neither a comment nor blank, a text or an element that holds no control, as the page shows it.
 */
export function textAfter(element: Element, labelled: boolean): string {
  const type = element.getAttribute("type")?.toLowerCase();
  if (labelled || element.localName !== "input" || (type !== "checkbox" && type !== "radio")) {
    return "";
  }
  for (let node = element.nextSibling; node !== null; node = node.nextSibling) {
    if (node.nodeType === Node.COMMENT_NODE) {
      continue;
    }
    if (node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() === "") {
      continue;
    }
    if (
      node instanceof Element &&
      (node.matches(CONTROLS) || node.querySelector(CONTROLS) !== null)
    ) {
      return "";
    }
    const text = quoted(node.textContent ?? "");
    return Array.from(text).length <= AFTER_LIMIT ? text : "";
  }
  return "";
}
