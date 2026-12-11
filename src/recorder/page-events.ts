// The page's own time, as what the extension draws in it waits on it: the types of event the page can hear, and the
// frames it draws. Nothing here runs as it loads, so that a check outside the browser imports it too.

/** Resolves once the page has been drawn: the next frame draws what changed before it, the one after has been shown. */
export function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

/**
 * Every type of event a page can listen to: the `on…` handlers of each of `sources`, and the types that have none. An
 * element's prototype gives each event an element can be the target of; the window's own (`unload`, `pagehide`, …)
 * never pass through an element, and a listener of `unload` is refused by the policy of many pages and keeps the page
 * out of the browser's back-forward cache. Self-contained, so that a check runs it in a page as it is.
 */
export function pageEventTypes(sources: readonly object[]): string[] {
  const types = new Set([
    "textInput",
    "focusin",
    "focusout",
    "DOMActivate",
    "DOMFocusIn",
    "DOMFocusOut",
    "compositionstart",
    "compositionupdate",
    "compositionend",
  ]);
  for (const source of sources) {
    // oxlint-disable-next-line guard-for-in -- the handlers are inherited: every key of the prototype chain is wanted.
    for (const key in source) {
      if (key.startsWith("on")) {
        types.add(key.slice(2));
      }
    }
  }
  return [...types];
}
