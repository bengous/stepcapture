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

/**
 * The element a click on `clicked` acts on: the control around it; else, for a part of an SVG drawing that nothing
 * names (an icon's `path`), the HTML element around the drawing, which carries what the tester meant (an id, a title).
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
  const root = drawing.getRootNode();
  return drawing.parentElement ?? (root instanceof ShadowRoot ? root.host : clicked);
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
