// The element a click began on: a click the browser gives to an element around the one pressed is the pressed one's.

// A press and the click that ends it, at most this far apart, are one gesture.
const PRESS_MS = 3000;

let pressed: { readonly element: Element; readonly at: number } | null = null;

export function elementOf(node: EventTarget | null): Element | null {
  return node instanceof Element ? node : null;
}

export function onPointerDown(event: PointerEvent): void {
  const element = elementOf(event.composedPath()[0] ?? event.target);
  pressed = element === null ? null : { element, at: Date.now() };
}

/**
 * The element the tester clicked: the one they pressed, when the click went to an element around it. A browser sends
 * the click to the nearest element holding both the press and the release, and a select that opens on the press (MUI's)
 * puts a backdrop under the pointer before the release: the click would go to `body`, which says nothing.
 */
export function clickedOf(event: MouseEvent): Element | null {
  const clicked = elementOf(event.composedPath()[0] ?? event.target);
  const press = pressed;
  pressed = null;
  if (
    clicked === null ||
    press === null ||
    event.detail === 0 ||
    Date.now() - press.at > PRESS_MS ||
    press.element === clicked ||
    !press.element.isConnected ||
    !clicked.contains(press.element)
  ) {
    return clicked;
  }
  return press.element;
}
