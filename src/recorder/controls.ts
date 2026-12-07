// The kinds of control the recorder tells apart: what a click acts on, a field whose own events make its step, a
// field the tester types in.
import { editableText } from "./editable.ts";

export const INTERACTIVE =
  "a[href], button, summary, label, [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=checkbox], [role=radio], [role=switch], [role=treeitem], [role=combobox], [role=slider], [role=spinbutton], input, select, textarea";
const FIELD_TYPES: ReadonlySet<string> = new Set([
  "checkbox",
  "radio",
  "text",
  "email",
  "password",
  "search",
  "tel",
  "url",
  "number",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
  "color",
  "range",
  "file",
]);
const UNTYPED_INPUTS: ReadonlySet<string> = new Set([
  "checkbox",
  "radio",
  "file",
  "range",
  "color",
  "button",
  "submit",
  "reset",
  "image",
  "hidden",
]);

// What names a part of a drawing as the page means it: an icon's `path` carries none of these, a chart's bar may.
const NAMING = ["id", "aria-label", "aria-labelledby"] as const;
// An icon is drawn small; a chart or a map, whose parts are what the tester clicks, is not.
const ICON_PX = 64;

/** Whether `drawing` is all `container` holds, but for blank text and comments: an icon is its container's content. */
function holdsOnly(container: ParentNode, drawing: Element): boolean {
  return [...container.childNodes].every(
    (node) =>
      node === drawing ||
      node.nodeType === Node.COMMENT_NODE ||
      (node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() === ""),
  );
}

// The parts of a drawing that paint, outside the definitions a drawing only refers to.
const PAINTED = "path, rect, circle, ellipse, line, polyline, polygon, text, use, image";
const UNPAINTED = "defs, symbol, clipPath, mask, pattern, marker";

/** Whether the closed boxes `a` and `b` share a point. */
function meet(a: DOMRect, b: DOMRect): boolean {
  return a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
}

/** Whether `box` holds the centre of `around`. */
function holdsCentre(box: DOMRect, around: DOMRect): boolean {
  const [x, y] = [around.left + around.width / 2, around.top + around.height / 2];
  return box.left <= x && x <= box.right && box.top <= y && y <= box.bottom;
}

/**
 * Whether `clicked`, a part of `drawing`, is one of several things the drawing shows (a star of a rating, a bar of a
 * sparkline): it meets no other painted part. The strokes of one icon meet; a rating's stars stand apart.
 */
function standsApart(clicked: Element, drawing: Element): boolean {
  if (clicked === drawing) {
    return false;
  }
  const box = clicked.getBoundingClientRect();
  const others = [...drawing.querySelectorAll(PAINTED)]
    .filter(
      (part) => part !== clicked && !part.contains(clicked) && part.closest(UNPAINTED) === null,
    )
    .map((part) => part.getBoundingClientRect())
    .filter((other) => other.width > 0 || other.height > 0);
  return others.length > 0 && others.every((other) => !meet(box, other));
}

/**
 * The element a click on `clicked` acts on: the control around it; else, for a part of an icon drawn in SVG that
 * nothing names (its `path`), the HTML element the icon is the whole content of, which carries what the tester meant
 * (an id, a title). It climbs only where a click at that element's centre reaches what was clicked: the centre lands
 * on the drawing, and on the part clicked when that part stands apart from the others. A part of a larger drawing (a
 * chart's bar, a map's region), of an icon beside other content (a chip's ×), of an icon alone in a wider element (a
 * table cell), or a star of a small rating stays the target: the step and its XPath point at what was clicked, not at
 * the middle of what holds it.
 */
export function clickTargetOf(clicked: Element): Element {
  const control = clicked.closest(INTERACTIVE);
  if (control !== null || !(clicked instanceof SVGElement)) {
    return control ?? clicked;
  }
  let drawing: Element = clicked;
  for (let part: Element | null = clicked; part instanceof SVGElement; part = part.parentElement) {
    if (NAMING.some((name) => part?.hasAttribute(name) === true)) {
      return clicked;
    }
    drawing = part;
  }
  // A drawing at the top of a shadow root is the content of the root's host.
  const root = drawing.getRootNode();
  const [home, container] =
    drawing.parentElement === null
      ? root instanceof ShadowRoot
        ? [root, root.host]
        : [null, null]
      : [drawing.parentElement, drawing.parentElement];
  if (home === null || container === null || !holdsOnly(home, drawing)) {
    return clicked;
  }
  const box = drawing.getBoundingClientRect();
  const centre = container.getBoundingClientRect();
  const reached =
    box.width <= ICON_PX &&
    box.height <= ICON_PX &&
    holdsCentre(box, centre) &&
    (!standsApart(clicked, drawing) || holdsCentre(clicked.getBoundingClientRect(), centre));
  return reached ? container : clicked;
}

/** Whether the tester types in `element`: a text area, or an input that takes text. */
export function isTyped(element: Element): boolean {
  return (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && !UNTYPED_INPUTS.has(element.type))
  );
}

/** Whether `element` makes its own step through `change`, so that a click on it is none. */
export function isField(element: Element): boolean {
  if (element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    return true;
  }
  return element instanceof HTMLInputElement && FIELD_TYPES.has(element.type);
}

/** A text field's value, or the text of an editable element's root. */
export function typedValueOf(element: Element): string {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
    ? element.value
    : editableText(element);
}
