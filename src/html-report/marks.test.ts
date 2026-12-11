import { describe, expect, test } from "bun:test";

import {
  LABEL_LIMIT,
  readHidden,
  readMarks,
  relabel,
  withHidden,
  withMark,
  withoutMark,
} from "./marks.ts";
import type { Mark, Marks } from "./marks.ts";

const SIZE = { width: 1280, height: 800 };
const ARROW: Mark = { kind: "arrow", x1: 10, y1: 20, x2: 300, y2: 200 };
const BOX: Mark = { kind: "box", x: 100, y: 100, w: 200, h: 50 };
const LABEL: Mark = { kind: "label", x: 400, y: 300, text: "Prix" };
const ALL: Marks = { ...SIZE, items: [ARROW, BOX, LABEL] };

describe("readMarks", () => {
  test("reads back what the page wrote", () => {
    expect(readMarks(JSON.parse(JSON.stringify(ALL)))).toEqual(ALL);
  });

  test("keeps only the marks inside the image, of a known kind, with a text", () => {
    const read = readMarks({
      ...SIZE,
      items: [
        ARROW,
        { ...BOX, x: 1281 },
        { ...BOX, w: -1 },
        { ...LABEL, text: "  " },
        { ...LABEL, text: "x".repeat(LABEL_LIMIT + 50) },
        { kind: "circle", x: 1, y: 1 },
        { kind: "hide", x: 0, y: 0, w: 10, h: 10 },
        { kind: "arrow", x1: Number.NaN, y1: 0, x2: 0, y2: 0 },
        "nonsense",
        null,
      ],
    });
    expect(read).toEqual({ ...SIZE, items: [ARROW, { ...LABEL, text: "x".repeat(LABEL_LIMIT) }] });
  });

  test("gives none for what is not marks, or for marks of which none is kept", () => {
    expect(readMarks(null)).toBeUndefined();
    expect(readMarks("marks")).toBeUndefined();
    expect(readMarks({ width: -1, height: 800, items: [BOX] })).toBeUndefined();
    expect(readMarks({ ...SIZE, items: "box" })).toBeUndefined();
    expect(readMarks({ ...SIZE, items: [{ kind: "box" }] })).toBeUndefined();
  });

  test("keeps at most a hundred marks", () => {
    expect(
      readMarks({ ...SIZE, items: Array.from({ length: 150 }, () => BOX) })?.items,
    ).toHaveLength(100);
  });
});

describe("changing a step's marks", () => {
  test("adds a mark last, on the image's size when the step had none", () => {
    const one = withMark(undefined, SIZE, ARROW);
    expect(one).toEqual({ ...SIZE, items: [ARROW] });
    expect(withMark(one, { width: 1, height: 1 }, BOX)).toEqual({ ...SIZE, items: [ARROW, BOX] });
  });

  test("adds none past a hundred", () => {
    const full = { ...SIZE, items: Array.from({ length: 100 }, () => BOX) };
    expect(withMark(full, SIZE, ARROW)).toBe(full);
  });

  test("takes a mark away, and gives none when it was the last", () => {
    expect(withoutMark(ALL, 1)?.items).toEqual([ARROW, LABEL]);
    expect(withoutMark({ ...SIZE, items: [BOX] }, 0)).toBeUndefined();
    expect(withoutMark(undefined, 0)).toBeUndefined();
  });

  test("changes a text, keeps it when the new one is empty, and changes nothing but a text", () => {
    expect(relabel(ALL, 2, "Total")?.items[2]).toEqual({ ...LABEL, text: "Total" });
    expect(relabel(ALL, 2, "  ")).toBe(ALL);
    expect(relabel(ALL, 0, "Total")).toEqual(ALL);
    expect(relabel(ALL, 2, "y".repeat(LABEL_LIMIT + 1))?.items[2]).toEqual({
      ...LABEL,
      text: "y".repeat(LABEL_LIMIT),
    });
  });
});

describe("areas hidden", () => {
  const AREA = { kind: "hide", x: 0, y: 0, w: 1280, h: 40 } as const;

  test("are kept with the step they were drawn on and its image's size, a hundred at most", () => {
    const one = withHidden([], 3, SIZE, AREA);
    expect(one).toEqual([{ ...AREA, ...SIZE, ref: 3 }]);
    const full = Array.from({ length: 100 }, () => one[0] ?? { ...AREA, ...SIZE, ref: 3 });
    expect(withHidden(full, 3, SIZE, AREA)).toBe(full);
  });

  test("are read back inside their image, on a step of the recording", () => {
    const kept = { ...AREA, ...SIZE, ref: 2 };
    expect(
      readHidden(
        [
          kept,
          { ...kept, ref: 7 },
          { ...kept, ref: 1.5 },
          { ...kept, w: 1281 },
          { ...kept, width: -1 },
          { ...kept, kind: "box" },
          "nonsense",
        ],
        7,
      ),
    ).toEqual([kept, { ...kept, kind: "hide" }]);
    expect(readHidden("nonsense", 7)).toEqual([]);
  });
});
