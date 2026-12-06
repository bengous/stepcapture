// The recorder's listeners on its window. A page's `document.open()` erases every listener of its window and document,
// the recorder's too (CKEditor 4 writes its editing frame so, after the recorder started in it): each listener is added
// again once the document's root element is replaced, which an observer of the document still sees.

type Added = readonly [string, EventListener, boolean | AddEventListenerOptions];

const added: Added[] = [];

new MutationObserver(() => {
  // Adding a listener that is still there does nothing.
  for (const [type, listener, options] of added) {
    globalThis.addEventListener(type, listener, options);
  }
}).observe(document, { childList: true });

/** Listens on the window for good, through a `document.open()` too. */
export function listen<K extends keyof WindowEventMap>(
  type: K,
  listener: (event: WindowEventMap[K]) => void,
  options: boolean | AddEventListenerOptions = true,
): void {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the listener only ever receives events of `type`.
  const general = listener as EventListener;
  added.push([type, general, options]);
  globalThis.addEventListener(type, general, options);
}
