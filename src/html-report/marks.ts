// What the person draws on a step's screenshot: an arrow, a frame or a text, the step's marks; or an area hidden, which
// belongs to the image and so to every step that shows it. Each is placed in the image's own pixels, `width` by
// `height`, so that it follows the image at any size. A hidden area is not drawn over the image when the page is
// saved: the image is saved with the area painted over (`editor/burn.ts`).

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
  | { readonly kind: "label"; readonly x: number; readonly y: number; readonly text: string };

/** An area to hide, in the pixels of an image. */
export interface Area {
  readonly kind: "hide";
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** What a tool draws: a mark of the step, or an area hidden on its image. */
export type Drawn = Mark | Area;

export type Tool = Drawn["kind"];

export const TOOL_KINDS: readonly Tool[] = ["arrow", "box", "label", "hide"];

/** A step's marks, on an image of `width` by `height` pixels. */
export interface Marks {
  readonly width: number;
  readonly height: number;
  readonly items: readonly Mark[];
}

/**
 * An area hidden on the screenshot of the step `ref`, of `width` by `height` pixels, and so on every step that shows
 * the same image: it belongs to the image, not to the step, and stays when the step is set aside.
 */
export interface Hidden extends Area {
  readonly ref: number;
  readonly width: number;
  readonly height: number;
}

/** The most marks a step keeps, and areas a story hides, and the longest text, whatever a page edited by hand holds. */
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
    case "box": {
      const { w, h } = raw;
      return isCount(x, width) && isCount(y, height) && isCount(w, width) && isCount(h, height)
        ? { kind: "box", x, y, w, h }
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

/** The span of a mark across the image, and down it: a text by the point it is written at. */
function spanOf(mark: Mark): { readonly x: [number, number]; readonly y: [number, number] } {
  switch (mark.kind) {
    case "arrow":
      return {
        x: [Math.min(mark.x1, mark.x2), Math.max(mark.x1, mark.x2)],
        y: [Math.min(mark.y1, mark.y2), Math.max(mark.y1, mark.y2)],
      };
    case "box":
      return { x: [mark.x, mark.x + mark.w], y: [mark.y, mark.y + mark.h] };
    default:
      return { x: [mark.x, mark.x], y: [mark.y, mark.y] };
  }
}

/** `marks` with its mark at `index` moved by `dx` across and `dy` down, as far as the image's edges let it. */
export function moveMark(marks: Marks, index: number, dx: number, dy: number): Marks {
  return {
    ...marks,
    items: marks.items.map((mark, at) => {
      if (at !== index) {
        return mark;
      }
      const span = spanOf(mark);
      const across = Math.round(Math.min(marks.width - span.x[1], Math.max(-span.x[0], dx)));
      const down = Math.round(Math.min(marks.height - span.y[1], Math.max(-span.y[0], dy)));
      return mark.kind === "arrow"
        ? {
            ...mark,
            x1: mark.x1 + across,
            y1: mark.y1 + down,
            x2: mark.x2 + across,
            y2: mark.y2 + down,
          }
        : { ...mark, x: mark.x + across, y: mark.y + down };
    }),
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

/** One area hidden read back, on a step of a recording of `stepCount` steps; `null` when it is not one. */
function readOneHidden(entry: unknown, stepCount: number): Hidden | null {
  if (typeof entry !== "object" || entry === null) {
    return null;
  }
  // Each key is read as unknown and checked before it is kept.
  const { ref, width, height, x, y, w, h } = entry as Record<string, unknown>;
  return typeof ref === "number" &&
    Number.isInteger(ref) &&
    isCount(ref, stepCount - 1) &&
    isCount(width, 100_000) &&
    isCount(height, 100_000) &&
    isCount(x, width) &&
    isCount(y, height) &&
    isCount(w, width) &&
    isCount(h, height)
    ? { kind: "hide", ref, width, height, x, y, w, h }
    : null;
}

/** The areas hidden read back from a page, for a recording of `stepCount` steps. */
export function readHidden(value: unknown, stepCount: number): readonly Hidden[] {
  return Array.isArray(value)
    ? value.slice(0, MARKS_LIMIT).flatMap((entry) => readOneHidden(entry, stepCount) ?? [])
    : [];
}

/** `hidden` with `area` hidden too, on the image of the step `ref`, of `size`; none past a hundred. */
export function withHidden(
  hidden: readonly Hidden[],
  ref: number,
  size: { readonly width: number; readonly height: number },
  area: Area,
): readonly Hidden[] {
  return hidden.length >= MARKS_LIMIT ? hidden : [...hidden, { ...area, ...size, ref }];
}
