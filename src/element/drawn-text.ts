// The text of an element as the page draws it, which a step's text and an accessible name are read from.
import { shownContentOf, valueTextAround } from "../mask/mask.ts";

// What a page holds and does not draw: the head's title, styles and scripts, a style or a script in the body.
const UNDRAWN = "head, script, style, noscript, template";

/**
 * The element's text as the page draws it, with `maskValues` the value text in it masked (`shownContentOf`): what
 * `UNDRAWN` holds is left out, so that a click on the page's background, `html`, is not named by its head's styles.
 * An XPath's text is the element's whole text (`locatorFacts`), which this is not.
 */
export function drawnContentOf(element: Element, maskValues: boolean): string {
  if (
    element.querySelector(UNDRAWN) === null ||
    (maskValues && valueTextAround(element) !== null)
  ) {
    return shownContentOf(element, maskValues);
  }
  return Array.from(element.childNodes, (child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      return child.textContent ?? "";
    }
    return child.nodeType === Node.ELEMENT_NODE && !(child as Element).matches(UNDRAWN)
      ? drawnContentOf(child as Element, maskValues)
      : "";
  }).join("");
}
