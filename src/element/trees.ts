// Order between nodes of different trees: a node in a shadow root and one in the document around its host have none
// of their own (`compareDocumentPosition` answers an arbitrary one), and the page shows the root where its host is.

/**
 * The elements matching `selector` that come before `element` as the page shows them, in order: those of the
 * document before the outermost shadow host of `element`, then, root by root inward, those before the next host or
 * `element` itself. Elements of shadow roots that do not hold `element` are not searched.
 */
export function precedingAcrossRoots(element: Element, selector: string): Element[] {
  const before: Element[] = [];
  for (let anchor: Element | null = element; anchor !== null;) {
    const placed: Element = anchor;
    const root = placed.getRootNode();
    const tree = root instanceof ShadowRoot ? root : placed.ownerDocument;
    const inTree = [...tree.querySelectorAll(selector)].filter(
      // oxlint-disable-next-line no-bitwise -- compareDocumentPosition answers with a bit mask.
      (found) => (found.compareDocumentPosition(placed) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    );
    before.unshift(...inTree);
    anchor = root instanceof ShadowRoot ? root.host : null;
  }
  return before;
}
