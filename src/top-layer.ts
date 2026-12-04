// A modal dialog opened with `showModal()`, a popover, and the overlays of Angular's CDK, which are popovers, sit in
// the browser's top layer, above any z-index of the page: what Stepcapture shows in a page goes there too, last.

/** An element that goes into the top layer when shown, with none of a popover's own look. */
export function topLayerElement(css: string): HTMLDivElement {
  const element = document.createElement("div");
  element.popover = "manual";
  element.style.cssText = `all:initial;${css}`;
  return element;
}

/** Shows `element` above whatever the page shows now, in its top layer or not. */
export function showOnTop(element: HTMLElement): void {
  if (element.matches(":popover-open")) {
    element.hidePopover();
  }
  document.documentElement.append(element);
  element.showPopover();
}
