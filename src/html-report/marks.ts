// What the person draws on a step's screenshot: an arrow, a frame, a text, or an area hidden. Each is placed in the
// image's own pixels, `width` by `height`, so that it follows the image at any size. A hidden area is not drawn over
// the image when the page is saved: the image is saved with the area painted over (`editor/burn.ts`), on every step
// that shows the same image.

export type Mark =
  | {
      readonly kind: "arrow";
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  | {
      readonly kind: "box";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    }
  | { readonly kind: "label"; readonly x: number; readonly y: number; readonly text: string }
  | {
      readonly kind: "hide";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    };

export type MarkKind = Mark["kind"];

export const MARK_KINDS: readonly MarkKind[] = ["arrow", "box", "label", "hide"];

/** A step's marks, on an image of `width` by `height` pixels. */
export interface Marks {
  readonly width: number;
  readonly height: number;
  readonly items: readonly Mark[];
}

/** An area hidden, in the pixels of an image. */
export type Area = Extract<Mark, { readonly kind: "hide" }>;

/** The most marks a step keeps, and the longest text, whatever a page edited by hand holds. */
const MARKS_LIMIT = 100;
export const LABEL_LIMIT = 200;

const isCount = (value: unknown, limit: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= limit;

/** One mark read back, inside an image of `width` by `height`; `null` when it is not one. */
function readMark(entry: unknown, width: number, height: number): Mark | null {
  if (typeof entry !== "object" || entry === null) {
    return null;
  }
  // Each key is read as unknown and checked before it is kept.
  const raw = entry as Record<string, unknown>;
  const [x, y] = [raw["x"], raw["y"]];
  switch (raw["kind"]) {
    case "arrow": {
      const { x1, y1, x2, y2 } = raw;
      return isCount(x1, width) && isCount(y1, height) && isCount(x2, width) && isCount(y2, height)
        ? { kind: "arrow", x1, y1, x2, y2 }
        : null;
    }
    case "box":
    case "hide": {
      const { w, h } = raw;
      return isCount(x, width) && isCount(y, height) && isCount(w, width) && isCount(h, height)
        ? { kind: raw["kind"], x, y, w, h }
        : null;
    }
    case "label": {
      const { text } = raw;
      return isCount(x, width) &&
        isCount(y, height) &&
        typeof text === "string" &&
        text.trim() !== ""
        ? { kind: "label", x, y, text: text.slice(0, LABEL_LIMIT) }
        : null;
    }
    default:
      return null;
  }
}

/** A step's marks read back from a page; `undefined` for none, or for what is not marks. */
export function readMarks(value: unknown): Marks | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const { width, height, items } = raw;
  if (!isCount(width, 100_000) || !isCount(height, 100_000) || !Array.isArray(items)) {
    return undefined;
  }
  const read = items.slice(0, MARKS_LIMIT).flatMap((item) => readMark(item, width, height) ?? []);
  return read.length === 0 ? undefined : { width, height, items: read };
}

/** `marks` with `mark` added last; on an image of `width` by `height` when the step had none. */
export function withMark(
  marks: Marks | undefined,
  size: { readonly width: number; readonly height: number },
  mark: Mark,
): Marks {
  const items = marks?.items ?? [];
  return items.length >= MARKS_LIMIT
    ? (marks ?? { ...size, items })
    : {
        width: marks?.width ?? size.width,
        height: marks?.height ?? size.height,
        items: [...items, mark],
      };
}

/** `marks` without its mark at `index`; `undefined` when none is left. */
export function withoutMark(marks: Marks | undefined, index: number): Marks | undefined {
  const items = marks?.items.filter((_, at) => at !== index) ?? [];
  return marks === undefined || items.length === 0 ? undefined : { ...marks, items };
}

/** `marks` with the text at `index` changed; an empty text keeps the one it had. */
export function relabel(marks: Marks | undefined, index: number, text: string): Marks | undefined {
  const label = text.trim() === "" ? undefined : text.slice(0, LABEL_LIMIT);
  if (marks === undefined || label === undefined) {
    return marks;
  }
  return {
    ...marks,
    items: marks.items.map((mark, at) =>
      at === index && mark.kind === "label" ? { ...mark, text: label } : mark,
    ),
  };
}

/** The areas `marks` hides. */
export function areasOf(marks: Marks | undefined): readonly Area[] {
  return (marks?.items ?? []).filter((mark): mark is Area => mark.kind === "hide");
}

/** `marks` without the areas it hides, which the image saved holds painted over; `undefined` when none is left. */
export function drawnMarks(marks: Marks | undefined): Marks | undefined {
  const items = marks?.items.filter((mark) => mark.kind !== "hide") ?? [];
  return marks === undefined || items.length === 0 ? undefined : { ...marks, items };
}
