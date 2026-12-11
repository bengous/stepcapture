// Where a part of a page shows in its frame's viewport, as the recorder measures it for a screenshot's covers
// (`src/screenshots/fields.ts`): cut by the boxes that surely clip it, never by one that might not.
import type { Rect } from "../messages.ts";

export function rectOf(rect: DOMRectReadOnly): Rect {
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

export function intersect(one: Rect, other: Rect): Rect | null {
  const left = Math.max(one.left, other.left);
  const top = Math.max(one.top, other.top);
  const right = Math.min(one.left + one.width, other.left + other.width);
  const bottom = Math.min(one.top + one.height, other.top + other.height);
  return right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top }
    : null;
}

/** Where a frame element's content box, its document's viewport, starts inside its border box: border and padding. */
export function contentInset(
  frame: Element,
  view: Window,
): { readonly x: number; readonly y: number } {
  const style = view.getComputedStyle(frame);
  return {
    x: frame.clientLeft + (Number.parseFloat(style.paddingLeft) || 0),
    y: frame.clientTop + (Number.parseFloat(style.paddingTop) || 0),
  };
}

export function moved(rect: Rect, by: { readonly x: number; readonly y: number }): Rect {
  return { ...rect, left: rect.left + by.x, top: rect.top + by.y };
}

export function parentOf(element: Element): Element | null {
  const parent = element.parentNode;
  if (parent instanceof Element || parent === null) {
    return parent;
  }
  // A shadow root: its host. A node of another realm is no `ShadowRoot` here, but has a host all the same.
  const host: unknown = Reflect.get(parent, "host");
  return host !== null && typeof host === "object" && "localName" in host
    ? (host as Element)
    : null;
}

type Escape = "fixed" | "absolute" | null;

// While set (`atPastScroll`), how far each scrolling box listed moved its content since a frame still painted: parts
// are measured where that frame shows them.
let pastScroll: ReadonlyMap<Element, { readonly x: number; readonly y: number }> | null = null;

/** Runs `work` with each part measured where it stood before the boxes of `shifts` scrolled by them. */
export function atPastScroll<T>(
  shifts: ReadonlyMap<Element, { readonly x: number; readonly y: number }>,
  work: () => T,
): T {
  const before = pastScroll;
  pastScroll = shifts;
  try {
    return work();
  } finally {
    pastScroll = before;
  }
}

/** How far the scrolling boxes of `pastScroll` among `from` and its ancestors moved what `from` holds. */
function shiftAbove(from: Element | null): { x: number; y: number } {
  const shift = { x: 0, y: 0 };
  const shifts = pastScroll;
  if (shifts === null) {
    return shift;
  }
  for (let current = from; current !== null; current = parentOf(current)) {
    const by = shifts.get(current);
    shift.x += by?.x ?? 0;
    shift.y += by?.y ?? 0;
  }
  return shift;
}

/** Where `element`'s box stands, unclipped, before the boxes around it scrolled by `atPastScroll`. */
export function atPastScrollOf(element: Element): Rect {
  return moved(rectOf(element.getBoundingClientRect()), shiftAbove(parentOf(element)));
}

/** What a positioned element escapes of its ancestors' boxes: all but a transformed one's, or those not positioned. */
function escapeOf(style: CSSStyleDeclaration): Escape {
  return style.position === "fixed" ? "fixed" : style.position === "absolute" ? "absolute" : null;
}

// Boxes whose overflow clips nothing: an inline box, and an element that makes no box of its own.
const NO_CLIP_DISPLAYS: ReadonlySet<string> = new Set(["inline", "contents", "none"]);

/** `rect` cut to `box` on the axes `style` clips. */
function clipped(rect: Rect, box: Rect, style: CSSStyleDeclaration): Rect {
  const clipsX = style.overflowX !== "visible";
  const clipsY = style.overflowY !== "visible";
  const left = clipsX ? Math.max(rect.left, box.left) : rect.left;
  const top = clipsY ? Math.max(rect.top, box.top) : rect.top;
  const right = clipsX
    ? Math.min(rect.left + rect.width, box.left + box.width)
    : rect.left + rect.width;
  const bottom = clipsY
    ? Math.min(rect.top + rect.height, box.top + box.height)
    : rect.top + rect.height;
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * The part of `rect`, drawn inside `from` and escaping its ancestors as `escape` says, that the boxes of `from` and
 * its ancestors let show, in their frame's viewport. Only a box that surely clips it counts: one that a positioned
 * element escapes, an inline one, or the root and the body, whose overflow is the viewport's, are skipped, so that the
 * part found is never smaller than the part drawn.
 */
export function visiblePart(rect: Rect, from: Element | null, escape: Escape, view: Window): Rect {
  // Before a box scrolled, what it holds stood where it scrolled from: the part and each box inside it move back.
  const shift = shiftAbove(from);
  let part = moved(rect, shift);
  let escaping = escape;
  for (let current = from; current !== null; current = parentOf(current)) {
    const own = pastScroll?.get(current);
    shift.x -= own?.x ?? 0;
    shift.y -= own?.y ?? 0;
    const { documentElement, body } = current.ownerDocument;
    if (current === documentElement || current === body) {
      continue;
    }
    const style = view.getComputedStyle(current);
    const holds =
      style.transform !== "none" ||
      (escaping === "absolute" && style.position !== "static") ||
      escaping === null;
    if (!holds) {
      continue;
    }
    escaping = escapeOf(style);
    if (!NO_CLIP_DISPLAYS.has(style.display)) {
      part = clipped(part, moved(rectOf(current.getBoundingClientRect()), shift), style);
    }
  }
  return part;
}

/** The part of `element` that the boxes of its ancestors let show. */
export function unclippedPart(element: Element, view: Window): Rect {
  return visiblePart(
    rectOf(element.getBoundingClientRect()),
    parentOf(element),
    escapeOf(view.getComputedStyle(element)),
    view,
  );
}
