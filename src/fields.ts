// Where a frame shows a value, read by its recorder when the service worker captures the tab: the screenshot covers
// each field that shows one (`src/covers.ts`). It only reads the page. Elements are told apart by their tag, not by
// `instanceof`: the elements of a frame of the same origin, read from its parent, come from another realm.
import { isEditable, isPasswordField } from "./mask.ts";
import type { FieldsReport, Rect } from "./messages.ts";
import { keepValues, repeatsIn, valueOfField } from "./repeats.ts";
import type { Place } from "./repeats.ts";
import { intersect, moved, unclippedPart } from "./visible.ts";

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

// Frames inside frames of the same origin are followed this deep at most; deeper ones are covered whole.
const MAX_DEPTH = 8;

type Shown = "secret" | "value" | null;

/** Whether `element` shows a value on screen, and whether that value is a password. */
function shownValue(element: Element): Shown {
  const tag = element.localName;
  if (tag === "input") {
    const type = (element.getAttribute("type") ?? "").toLowerCase();
    if (NO_VALUE_SHOWN.has(type) || type === "password" || valueOfField(element) === "") {
      return null;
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
  if (editableRoot || (VALUE_ROLES.has(role) && !NATIVE.has(tag))) {
    return element.textContent.trim() === "" && role !== "slider" ? null : "value";
  }
  return null;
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

interface Found {
  readonly fields: FieldsReport["fields"][number][];
  readonly frames: FieldsReport["frames"][number][];
  /** Each value a field holds, shown or not, and whether it is a password. */
  readonly values: Map<string, boolean>;
  readonly places: Place[];
}

function emptyFound(): Found {
  return { fields: [], frames: [], values: new Map(), places: [] };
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
function findIn(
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
    if (shown !== null || isPasswordField(element)) {
      keepValues(element, shown !== "value", found.values);
    }
    if (shown === null || !element.checkVisibility({ visibilityProperty: true })) {
      continue;
    }
    const part = intersect(moved(unclippedPart(element, view), offset), clip);
    if (part !== null) {
      found.fields.push({ ...part, secret: shown === "secret" });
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
  if (depth >= MAX_DEPTH || transformed(frame)) {
    // Its fields cannot be placed: the frame is covered whole if it shows any value.
    const within = emptyFound();
    findIn(inner, { x: 0, y: 0 }, { left: 0, top: 0, width: 1e9, height: 1e9 }, MAX_DEPTH, within);
    if (within.fields.length > 0 || within.frames.length > 0) {
      found.fields.push({ ...visible, secret: within.fields.some(({ secret }) => secret) });
    }
    return;
  }
  findIn(inner, { x: box.left, y: box.top }, visible, depth + 1, found);
}

/**
 * Where this frame shows a value, in its viewport: the visible part of each field that shows one, including the
 * fields of its frames of the same origin, and each frame of another origin, which reports for itself.
 */
export function fieldsReport(): FieldsReport {
  const viewport = { width: innerWidth, height: innerHeight };
  const read = emptyFound();
  findIn(document, { x: 0, y: 0 }, { left: 0, top: 0, ...viewport }, 0, read);
  for (const place of read.places) {
    read.fields.push(...repeatsIn(place, read.values));
  }
  return { viewport, fields: read.fields, frames: read.frames };
}

/** Whether this frame's parent cannot read it, so that it reports for itself: the top frame, or one of another origin. */
export function reportsForItself(): boolean {
  return globalThis.window === globalThis.top || globalThis.frameElement === null;
}
