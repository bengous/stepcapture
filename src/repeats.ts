// The page's text that repeats a value a field holds, a summary, a greeting, a debug view of a form, found by the
// recorder for a screenshot's covers (`src/fields.ts`): the exact text, in the document of the field or one read with
// it, while a field holds it.
import { isEditable } from "./mask.ts";
import type { FieldsReport, Rect } from "./messages.ts";
import { intersect, moved, rectOf, visiblePart } from "./visible.ts";

type Field = FieldsReport["fields"][number];

/** What a field of any realm holds. */
export function valueOfField(element: Element): string {
  const value: unknown = Reflect.get(element, "value");
  return typeof value === "string" ? value : "";
}

/** A document read for the report, where its text is then searched for the values found. */
export interface Place {
  readonly elements: readonly Element[];
  readonly view: Window;
  readonly offset: { readonly x: number; readonly y: number };
  readonly clip: Rect;
}

// A value is searched for in the page's text from this length on: a shorter one would cover any word holding it.
const MIN_REPEAT = 4;
const MAX_VALUES = 200;
const MAX_VALUE_LENGTH = 500;
// Text the page does not draw as text, or draws inside a field already covered.
const UNDRAWN_TEXT: ReadonlySet<string> = new Set([
  "noscript",
  "option",
  "script",
  "style",
  "template",
  "textarea",
  "title",
]);

/** Keeps what `field` holds, a line at a time, to find it again in the page's text. */
export function keepValues(field: Element, secret: boolean, values: Map<string, boolean>): void {
  const tag = field.localName;
  const texts =
    tag === "input" || tag === "textarea"
      ? valueOfField(field).split("\n")
      : isEditable(field)
        ? Array.from(textNodesIn(field), (node) => node.data)
        : [];
  for (const text of texts) {
    const value = text.trim();
    if (
      value.length >= MIN_REPEAT &&
      value.length <= MAX_VALUE_LENGTH &&
      values.size < MAX_VALUES
    ) {
      values.set(value, secret || values.get(value) === true);
    }
  }
}

function* textNodesIn(element: Element): Generator<Text> {
  for (const child of element.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      yield child as Text;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      yield* textNodesIn(child as Element);
    }
  }
}

/** Whether `element` is in a field, whose own text is covered with it. */
function inField(element: Element): boolean {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (isEditable(current) || UNDRAWN_TEXT.has(current.localName)) {
      return true;
    }
  }
  return false;
}

/** The boxes of each time `value` shows in `node`'s text, cut as its element's boxes cut them. */
function boxesOf(node: Text, value: string, place: Place): Rect[] {
  const element = node.parentElement;
  if (element === null) {
    return [];
  }
  const range = node.ownerDocument.createRange();
  const boxes: Rect[] = [];
  for (
    let at = node.data.indexOf(value);
    at !== -1;
    at = node.data.indexOf(value, at + value.length)
  ) {
    range.setStart(node, at);
    range.setEnd(node, at + value.length);
    for (const box of range.getClientRects()) {
      const seen = visiblePart(rectOf(box), element, null, place.view);
      const part = intersect(moved(seen, place.offset), place.clip);
      if (part !== null) {
        boxes.push(part);
      }
    }
  }
  return boxes;
}

/** Where the page's text in `place` repeats one of `values`, as long as a field holds it. */
export function repeatsIn(place: Place, values: ReadonlyMap<string, boolean>): Field[] {
  const repeats: Field[] = [];
  if (values.size === 0) {
    return repeats;
  }
  for (const element of place.elements) {
    for (const child of element.childNodes) {
      const hits =
        child.nodeType === Node.TEXT_NODE
          ? [...values].filter(([value]) => (child as Text).data.includes(value))
          : [];
      if (
        hits.length === 0 ||
        inField(element) ||
        !element.checkVisibility({ visibilityProperty: true })
      ) {
        continue;
      }
      for (const [value, secret] of hits) {
        repeats.push(...boxesOf(child as Text, value, place).map((box) => ({ ...box, secret })));
      }
    }
  }
  return repeats;
}
