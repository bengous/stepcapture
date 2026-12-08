// Whether a frame is drawn as its document is laid out: a frame a transform or a zoom scales, turns or mirrors cannot
// have its fields placed one by one, and is covered whole (`src/screenshots/fields.ts`).

// A computed matrix entry this close to the identity's is the identity's.
const IDENTITY_SLACK = 1e-6;

// What `matrix(a, b, c, d, e, f)` and `matrix3d`'s sixteen entries, column by column, hold for the identity, but for
// the translation (`null`), which only moves.
const IDENTITY_2D = [1, 0, 0, 1, null, null];
const IDENTITY_3D = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, null, null, null, 1];

/**
 * Whether a computed `transform` does more than move what it applies to: a scale, a turn, a mirror, a skew or a
 * perspective. A value it cannot read does.
 */
export function turnsBy(transform: string): boolean {
  if (transform === "none" || transform === "") {
    return false;
  }
  const matrix = /^matrix(3d)?\(([^)]*)\)$/u.exec(transform);
  const identity = matrix?.[1] === undefined ? IDENTITY_2D : IDENTITY_3D;
  const entries = (matrix?.[2] ?? "").split(",").map(Number);
  return (
    matrix === null ||
    entries.length !== identity.length ||
    entries.some((entry, index) => {
      const fixed = identity[index];
      return (
        !Number.isFinite(entry) ||
        (typeof fixed === "number" && Math.abs(entry - fixed) > IDENTITY_SLACK)
      );
    })
  );
}

/**
 * Whether the computed style turns, mirrors or scales its element: by `transform`, by the `rotate` or `scale`
 * properties, which `transform` does not show, or along a motion path (`offset-path`), which may turn it.
 */
export function turnsStyle(
  style: Pick<CSSStyleDeclaration, "transform" | "getPropertyValue">,
): boolean {
  const rotate = style.getPropertyValue("rotate").trim();
  const scale = style.getPropertyValue("scale").trim();
  const path = style.getPropertyValue("offset-path").trim();
  return (
    turnsBy(style.transform) ||
    !(rotate === "" || rotate === "none" || /(^|\s)-?0+(\.0+)?[a-z]*$/u.test(rotate)) ||
    !(scale === "" || scale === "none" || scale.split(/\s+/u).every((one) => Number(one) === 1)) ||
    !(path === "" || path === "none")
  );
}

/** The element `element` is drawn within: its slot, its parent, or the host of its shadow root. */
function drawnWithin(element: Element): Element | null {
  if (element.assignedSlot !== null) {
    return element.assignedSlot;
  }
  if (element.parentElement !== null) {
    return element.parentElement;
  }
  const root = element.getRootNode();
  const host: unknown = "host" in root ? root.host : null;
  return host !== null && typeof host === "object" && "localName" in host
    ? (host as Element)
    : null;
}

/**
 * Whether the frame is not drawn as its document is laid out: a transform or a CSS `zoom`, on it or on an element it
 * is drawn within, scales, turns or mirrors it, and its document's pixels are then not its parent's. A scale or a
 * zoom changes its bounding box, which is drawn, and not its `offsetWidth` or `clientWidth`; a mirror or a half turn
 * keeps its size, and is read from the computed style of the frame and of each element around it in its document.
 */
export function transformed(frame: Element, view: Window): boolean {
  const rect = frame.getBoundingClientRect();
  const width: unknown = Reflect.get(frame, "offsetWidth");
  const height: unknown = Reflect.get(frame, "offsetHeight");
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    Math.abs(rect.width - width) > 0.5 ||
    Math.abs(rect.height - height) > 0.5
  ) {
    return true;
  }
  for (let element: Element | null = frame; element !== null; element = drawnWithin(element)) {
    if (turnsStyle(view.getComputedStyle(element))) {
      return true;
    }
  }
  return false;
}
