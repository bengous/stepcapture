// The page's text that repeats a value a field holds, a summary, a greeting, a debug view of a form, found by the
// recorder for a screenshot's covers (`src/screenshots/fields.ts`): the exact text, in the document of the field or one read with
// it, while a field holds it.
import { exactKey, folded, loosened, looseKey, rangesOf, typedLength } from "../mask/fold.ts";
import { isEditable } from "../mask/mask.ts";
import type { FieldsReport, Rect } from "../messages.ts";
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
    // An editor's filler (U+200B, U+2060) draws nothing: the page shows the value without it.
    const value = text.replaceAll(/\p{Cf}/gu, "").trim();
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

/** The boxes of each range of `node`'s text, cut as its element's boxes cut them. */
function boxesOf(
  node: Text,
  ranges: ReadonlyArray<readonly [number, number]>,
  place: Place,
): Rect[] {
  const element = node.parentElement;
  if (element === null) {
    return [];
  }
  const range = node.ownerDocument.createRange();
  const boxes: Rect[] = [];
  for (const [start, end] of ranges) {
    range.setStart(node, start);
    range.setEnd(node, end);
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

/** The values searched for in the page's text, as they are looked for, by whether they are passwords. */
export interface Sought {
  /** Each value a field holds, as it is spaced and cased (`exactKey` in `src/mask/fold.ts`). */
  readonly exact: Readonly<Record<"plain" | "secret", readonly string[]>>;
  /** Each value remembered, whatever its case and spacing (`looseKey` in `src/mask/fold.ts`). */
  readonly loose: Readonly<Record<"plain" | "secret", readonly string[]>>;
}

// Between two text nodes in the text searched at once: no key holds it (`bySecret`) and the fold keeps it as it is,
// so a part found ends in the node it starts in (`foundIn`).
export const BETWEEN_NODES = "\u0000";

function bySecret(
  values: Iterable<readonly [string, boolean]>,
  keyOf: (value: string) => string,
  floor: number,
): Readonly<Record<"plain" | "secret", readonly string[]>> {
  const plain = new Set<string>();
  const secret = new Set<string>();
  for (const [value, isSecret] of values) {
    const key = keyOf(value);
    if (typedLength(value) >= floor && key !== "" && !key.includes(BETWEEN_NODES)) {
      (isSecret ? secret : plain).add(key);
    }
  }
  return { plain: [...plain], secret: [...secret] };
}

/**
 * What to search the page's text for, folded both sides as the text export compares them (`src/mask/fold.ts`): each value a
 * field holds, as it is spaced and cased; each value the recorder remembers the tester typed or chose
 * (`rememberedValues` in `src/mask/mask.ts`), whatever its case and spacing. A field's value from `MIN_REPEAT` characters
 * on as typed (`typedLength`).
 */
export function soughtOf(
  values: ReadonlyMap<string, boolean>,
  remembered: ReadonlyMap<string, boolean>,
): Sought {
  // A remembered value was kept from `REPEAT_FLOOR` characters on as typed (`rememberValue`); its key may be shorter.
  return {
    exact: bySecret(values, exactKey, MIN_REPEAT),
    loose: bySecret(remembered, looseKey, 0),
  };
}

/** The index of the last of `offsets`, sorted, that is not past `at`. */
function nodeAt(offsets: readonly number[], at: number): number {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((offsets[middle] ?? 0) <= at) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/** The text nodes of `place`, and their text as one, each node's at its offset. */
function textOfPlace(place: Place): {
  readonly nodes: readonly Text[];
  readonly offsets: readonly number[];
  readonly text: string;
} {
  const nodes: Text[] = [];
  const offsets: number[] = [];
  const parts: string[] = [];
  let length = 0;
  for (const element of place.elements) {
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const { data } = child as Text;
        nodes.push(child as Text);
        offsets.push(length);
        parts.push(data, BETWEEN_NODES);
        length += data.length + BETWEEN_NODES.length;
      }
    }
  }
  return { nodes, offsets, text: parts.join("") };
}

// The parts of each node a value shows in, by the node's index, then by whether the value is a password.
type Found = Map<number, Map<boolean, Array<readonly [number, number]>>>;

/** Where `sought` shows in the text of `place`'s nodes (`textOfPlace`), by node. */
function foundIn({ offsets, text }: ReturnType<typeof textOfPlace>, sought: Sought): Found {
  const groups = [
    { loose: false, secret: false, keys: sought.exact.plain },
    { loose: false, secret: true, keys: sought.exact.secret },
    { loose: true, secret: false, keys: sought.loose.plain },
    { loose: true, secret: true, keys: sought.loose.secret },
  ].filter(({ keys }) => keys.length > 0);
  const exact = groups.some(({ loose }) => !loose) ? folded(text) : null;
  const loose = groups.some(({ loose: isLoose }) => isLoose) ? loosened(text) : null;
  const found: Found = new Map();
  for (const group of groups) {
    const fold = group.loose ? loose : exact;
    for (const [start, end] of fold === null ? [] : rangesOf(fold, group.keys)) {
      const index = nodeAt(offsets, start);
      const offset = offsets[index] ?? 0;
      const inNode = found.get(index) ?? new Map<boolean, Array<readonly [number, number]>>();
      found.set(index, inNode);
      // Past its node, the range would throw when placed: no report, and no screenshot kept, rather than a part shown.
      inNode.set(group.secret, [
        ...(inNode.get(group.secret) ?? []),
        [start - offset, end - offset],
      ]);
    }
  }
  return found;
}

/**
 * Where the page's text in `place` shows one of the values `sought`. Its text nodes are searched as one text, each
 * value once (`rangesOf` in `src/mask/fold.ts`), then each part found is placed in its node.
 */
export function repeatsIn(place: Place, sought: Sought): Field[] {
  const empty = [sought.exact, sought.loose].every(
    ({ plain, secret }) => plain.length === 0 && secret.length === 0,
  );
  if (empty) {
    return [];
  }
  const read = textOfPlace(place);
  const repeats: Field[] = [];
  for (const [index, bySecretness] of foundIn(read, sought)) {
    const node = read.nodes[index];
    const element = node?.parentElement ?? null;
    if (
      node === undefined ||
      element === null ||
      inField(element) ||
      !element.checkVisibility({ visibilityProperty: true })
    ) {
      continue;
    }
    for (const [secret, ranges] of bySecretness) {
      repeats.push(...boxesOf(node, ranges, place).map((box) => ({ ...box, secret })));
    }
  }
  return repeats;
}
