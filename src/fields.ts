// Where a frame shows a value, read by its recorder when the service worker captures the tab: the screenshot covers
// each field that shows one (`src/covers.ts`). It only reads the page. Elements are told apart by their tag, not by
// `instanceof`: the elements of a frame of the same origin, read from its parent, come from another realm.
import { rememberedIn } from "./frame-memory.ts";
import { isEditable, isPasswordField } from "./mask.ts";
import type { FieldsReport, Rect } from "./messages.ts";
import { keepValues, valueOfField } from "./repeats.ts";
import type { Place } from "./repeats.ts";
import { intersect, moved, parentOf, unclippedPart } from "./visible.ts";

// Inputs whose look says nothing the tester typed: a box or a radio button shows a state, which the export keeps
// too; a button shows the application's label. A password field draws dots by itself.
const NO_VALUE_SHOWN: ReadonlySet<string> = new Set([
  "button",
  "checkbox",
  "hidden",
  "image",
  "radio",
  "reset",
  "submit",
]);

// Widgets a page builds from other elements, whose text is the value chosen or typed: a custom select, a spin box,
// a slider.
const VALUE_ROLES: ReadonlySet<string> = new Set([
  "combobox",
  "searchbox",
  "slider",
  "spinbutton",
  "textbox",
]);

const NATIVE: ReadonlySet<string> = new Set(["input", "select", "textarea"]);

// What ends the widget a combobox's field belongs to: another field, a label, a heading, a link, a frame. Not when
// the page hides it from assistive technology, as MUI's outline hides the legend it draws its notch with
// (`endsWidget`).
const WIDGET_ENDS =
  "input:not([type=hidden]), select, textarea, label, legend, a[href], h1, h2, h3, h4, h5, h6, iframe, [role=combobox], [role=textbox], [role=searchbox], [contenteditable]:not([contenteditable=false])";
// A widget is taken no taller than this, or three times its field: past it, an ancestor holds more than the widget.
const WIDGET_MAX_HEIGHT_PX = 160;
const WIDGET_MAX_DEPTH = 8;

// Frames inside frames of the same origin are followed this deep at most; deeper ones are covered whole.
const MAX_DEPTH = 8;

type Shown = "secret" | "value" | null;

/**
 * Whether `element` is the field of a combobox a page builds: a select or tags input (react-select, MUI Autocomplete,
 * a chip list) shows the chosen value beside its field, in elements no role names, and the field itself is often
 * empty.
 */
function isComboboxField(element: Element): boolean {
  const role = element.getAttribute("role")?.toLowerCase() ?? "";
  const tag = element.localName;
  if (tag === "input") {
    const popup = element.getAttribute("aria-haspopup")?.toLowerCase() ?? "false";
    return role === "combobox" || element.hasAttribute("aria-autocomplete") || popup !== "false";
  }
  return role === "combobox" && !NATIVE.has(tag);
}

/**
 * The widget a combobox's field belongs to: its ancestors up to the first that draws a box, as long as they hold no
 * other field, label, heading or link and are not much taller than the field. Its text is the value shown.
 */
function widgetOf(field: Element): Element {
  const limit = Math.max(WIDGET_MAX_HEIGHT_PX, 3 * field.getBoundingClientRect().height);
  const { documentElement, body } = field.ownerDocument;
  let widget = field;
  let up = parentOf(field);
  for (let depth = 0; up !== null && depth < WIDGET_MAX_DEPTH; depth += 1) {
    if (up === documentElement || up === body || up.getBoundingClientRect().height > limit) {
      break;
    }
    const inner = widget;
    const ends = Array.from(up.querySelectorAll(WIDGET_ENDS)).some(
      (one) =>
        one !== field && !inner.contains(one) && !one.contains(field) && endsWidget(one, field),
    );
    if (ends) {
      break;
    }
    widget = up;
    // The box the page draws around the widget, its border, background or shadow, holds the value shown.
    if (framed(up)) {
      break;
    }
    up = parentOf(up);
  }
  return widget;
}

/**
 * Whether `element`, a field, label, heading, link or frame, ends the widget of `field`: not one hidden from assistive
 * technology, nor the field's own label, nor a link that leads nowhere, as a chip's × button built as `<a href="javascript:void(0)">` (Tom Select).
 */
function endsWidget(element: Element, field: Element): boolean {
  if (element.closest("[aria-hidden=true]") !== null) {
    return false;
  }
  // The field's own label, which Angular Material floats inside the box around its chips.
  if (
    element.localName === "label" &&
    field.id !== "" &&
    element.getAttribute("for") === field.id
  ) {
    return false;
  }
  const href = element.localName === "a" ? (element.getAttribute("href") ?? "").trim() : null;
  return href === null || !/^(?:#|javascript:)/iu.test(href);
}

/**
 * Whether `element`, built from other elements, shows the option chosen as its text: a button that opens a listbox
 * (Headless UI's `Listbox`), a listbox that opens one (Choices).
 */
function isSelectBox(element: Element): boolean {
  const popup = element.getAttribute("aria-haspopup")?.toLowerCase() ?? "false";
  const role = element.getAttribute("role")?.toLowerCase() ?? "";
  return (
    !NATIVE.has(element.localName) &&
    (popup === "listbox" || (role === "listbox" && popup !== "false"))
  );
}

/** Whether `element` draws its text: shown, not transparent, its glyphs not transparent. */
function drawsText(element: Element): boolean {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  const clear = /^(?:transparent|rgba\(.*,\s*0\))$/u;
  return (
    style !== undefined &&
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    !clear.test(style.color) &&
    !clear.test(style.getPropertyValue("-webkit-text-fill-color"))
  );
}

/** Whether `element` draws a box: a border, a background or a shadow. */
function framed(element: Element): boolean {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  if (style === undefined) {
    return false;
  }
  const sides = ["Top", "Right", "Bottom", "Left"] as const;
  const bordered = sides.some(
    (side) =>
      Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
      style.getPropertyValue(`border-${side.toLowerCase()}-style`) !== "none",
  );
  const filled = !/^(?:transparent|rgba\(.*,\s*0\))$/u.test(style.backgroundColor);
  return bordered || filled || style.boxShadow !== "none";
}

/** Whether `element` shows a value on screen, and whether that value is a password. */
function shownValue(element: Element): Shown {
  const tag = element.localName;
  if (tag === "input") {
    const type = (element.getAttribute("type") ?? "").toLowerCase();
    if (NO_VALUE_SHOWN.has(type) || type === "password") {
      return null;
    }
    if (valueOfField(element) === "") {
      return isComboboxField(element) ? "value" : null;
    }
    return isPasswordField(element) ? "secret" : "value";
  }
  if (tag === "textarea") {
    return valueOfField(element) === "" ? null : "value";
  }
  if (tag === "select") {
    return element.querySelector("option") === null ? null : "value";
  }
  const editableRoot =
    isEditable(element) && (element.parentElement === null || !isEditable(element.parentElement));
  const role = element.getAttribute("role")?.toLowerCase() ?? "";
  if (isSelectBox(element)) {
    return element.textContent.trim() === "" ? null : "value";
  }
  if (editableRoot || (VALUE_ROLES.has(role) && !NATIVE.has(tag))) {
    return element.textContent.trim() === "" && role !== "slider" && role !== "combobox"
      ? null
      : "value";
  }
  return null;
}

/** Whether a field in `root` shows a value, and whether one of them is a password. */
export function valueIn(root: Element): Shown {
  let found: Shown = null;
  for (const element of [root, ...root.querySelectorAll("*")]) {
    const shown = shownValue(element);
    if (shown === "secret") {
      return shown;
    }
    found ??= shown;
  }
  return found;
}

function elementsIn(root: Document | ShadowRoot): Element[] {
  return Array.from(root.querySelectorAll("*")).flatMap((one) => [
    one,
    ...(one.shadowRoot === null ? [] : elementsIn(one.shadowRoot)),
  ]);
}

/** The document of a frame of the same origin; `null` for another origin or no document yet. */
function sameOriginDocument(frame: Element): Document | null {
  try {
    const document: unknown = Reflect.get(frame, "contentDocument");
    return document !== null && typeof document === "object" && "documentElement" in document
      ? (document as Document)
      : null;
  } catch {
    return null;
  }
}

/** A part of the frame that shows a value, with the node that shows it (`src/sent-fields.ts`). */
export type FoundField = FieldsReport["fields"][number] & { readonly source: Node };

export interface Found {
  readonly fields: FoundField[];
  readonly frames: FieldsReport["frames"][number][];
  /** Each value a field holds, shown or not, and whether it is a password. */
  readonly values: Map<string, boolean>;
  readonly places: Place[];
  /** What the recorders of the frames of the same origin read remember (`src/frame-memory.ts`). */
  readonly remembered: Map<string, boolean>;
  /** A frame whose fields cannot be placed, covered whole if its text shows a value sought (`fieldsReport`). */
  readonly wholes: { readonly field: FoundField; readonly places: readonly Place[] }[];
}

export function emptyFound(): Found {
  return {
    fields: [],
    frames: [],
    values: new Map(),
    places: [],
    remembered: new Map(),
    wholes: [],
  };
}

/** The content box of a frame element: where its document's viewport sits, in the parent's viewport. */
function contentBox(frame: Element, view: Window): Rect {
  const rect = frame.getBoundingClientRect();
  const style = view.getComputedStyle(frame);
  const padLeft = Number.parseFloat(style.paddingLeft) || 0;
  const padTop = Number.parseFloat(style.paddingTop) || 0;
  const padRight = Number.parseFloat(style.paddingRight) || 0;
  const padBottom = Number.parseFloat(style.paddingBottom) || 0;
  return {
    left: rect.left + frame.clientLeft + padLeft,
    top: rect.top + frame.clientTop + padTop,
    width: Math.max(0, frame.clientWidth - padLeft - padRight),
    height: Math.max(0, frame.clientHeight - padTop - padBottom),
  };
}

/** Whether a transform scales or turns the frame: its document's pixels are then not its parent's. */
function transformed(frame: Element): boolean {
  const rect = frame.getBoundingClientRect();
  const width: unknown = Reflect.get(frame, "offsetWidth");
  const height: unknown = Reflect.get(frame, "offsetHeight");
  return (
    typeof width !== "number" ||
    typeof height !== "number" ||
    Math.abs(rect.width - width) > 0.5 ||
    Math.abs(rect.height - height) > 0.5
  );
}

/** Finds what `document` shows, placed by `offset` in the report's viewport and cut to `clip`. */
export function findIn(
  document: Document,
  offset: { readonly x: number; readonly y: number },
  clip: Rect,
  depth: number,
  found: Found,
): void {
  const view = document.defaultView;
  if (view === null) {
    return;
  }
  const elements = elementsIn(document);
  found.places.push({ elements, view, offset, clip });
  for (const element of elements) {
    const tag = element.localName;
    if (tag === "iframe" || tag === "frame") {
      findInFrame(element, view, offset, clip, depth, found);
      continue;
    }
    const shown = shownValue(element);
    // A value is searched for in the page's text only where its field draws it, a password's wherever it is: a code
    // editor's hidden text area would cover each word of its code in the page's prose. What the tester typed in a
    // field the page hid since is remembered apart (`rememberValue` in `src/mask.ts`).
    if (isPasswordField(element) || (shown !== null && drawsText(element))) {
      keepValues(element, shown !== "value", found.values);
    }
    if (shown === null || !element.checkVisibility({ visibilityProperty: true })) {
      continue;
    }
    // A combobox's field is covered with the widget that shows its value, and an empty one only if that shows text.
    const covered = isComboboxField(element) ? widgetOf(element) : element;
    if (covered !== element && covered.textContent.trim() === "" && valueOfField(element) === "") {
      continue;
    }
    const part = intersect(moved(unclippedPart(covered, view), offset), clip);
    if (part !== null) {
      found.fields.push({ ...part, secret: shown === "secret", source: covered });
    }
  }
}

function findInFrame(
  frame: Element,
  view: Window,
  offset: { readonly x: number; readonly y: number },
  clip: Rect,
  depth: number,
  found: Found,
): void {
  if (!frame.checkVisibility({ visibilityProperty: true })) {
    return;
  }
  const box = moved(contentBox(frame, view), offset);
  const visible = intersect(box, clip);
  const inner = sameOriginDocument(frame);
  if (inner === null) {
    found.frames.push({ box, clip: visible });
    return;
  }
  if (visible === null) {
    return;
  }
  // What the frame's own recorder remembers it was typed there, a chip once its field is empty, is searched for in
  // every place read, as the parent's own memory is.
  rememberedIn(inner.defaultView, found.remembered);
  if (depth >= MAX_DEPTH || transformed(frame)) {
    // Its fields cannot be placed: the frame is covered whole if it shows any value, in a field or in its text.
    const within = emptyFound();
    findIn(inner, { x: 0, y: 0 }, { left: 0, top: 0, width: 1e9, height: 1e9 }, MAX_DEPTH, within);
    for (const [into, from] of [
      [found.values, within.values],
      [found.remembered, within.remembered],
    ] as const) {
      for (const [value, secret] of from) {
        into.set(value, into.get(value) === true || secret);
      }
    }
    const field = { ...visible, secret: within.fields.some(({ secret }) => secret), source: frame };
    if (within.fields.length > 0 || within.frames.length > 0) {
      found.fields.push(field);
    } else {
      const places = [...within.places, ...within.wholes.flatMap((whole) => whole.places)];
      found.wholes.push({ field, places });
    }
    return;
  }
  findIn(inner, { x: box.left, y: box.top }, visible, depth + 1, found);
}
