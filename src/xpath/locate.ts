// The one place the page's XPath engine runs: each candidate of `src/xpath/locators.ts` evaluated in the frame's document,
// against the step's element.
import type { LocateXPath } from "./locators.ts";

/** What `xpath` finds in this frame's document, and where `element` is among its matches. */
export function locator(element: Element): LocateXPath {
  return (xpath) => {
    try {
      const found = document.evaluate(
        xpath,
        document,
        null,
        XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
        null,
      );
      let position = 0;
      for (let index = 0; index < found.snapshotLength && position === 0; index += 1) {
        if (found.snapshotItem(index) === element) {
          position = index + 1;
        }
      }
      return { matches: found.snapshotLength, position };
    } catch {
      return { matches: 0, position: 0 };
    }
  };
}
