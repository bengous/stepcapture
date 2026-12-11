import { describe, expect, test } from "bun:test";

import type { Rect } from "../messages.ts";
import { coverDrawing, highlightDrawing } from "./canvas.ts";
import { RING_MIN_SIDE_PX, frameBox } from "./highlight.ts";
import type { Framed } from "./highlight.ts";

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  /** The context's properties set before the call, as the call draws with them. */
  readonly state: Readonly<Record<string, unknown>>;
}

/** A 2D context that draws nothing and keeps each call, with the properties set when it was made. */
function recording(): { context: OffscreenCanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const state: Record<string, unknown> = {};
  const context = new Proxy(state, {
    get:
      (_, name: string) =>
      (...args: unknown[]) => {
        calls.push({ name, args, state: { ...state } });
      },
    set: (_, name: string, value: unknown) => {
      state[name] = value;
      return true;
    },
  }) as unknown as OffscreenCanvasRenderingContext2D;
  return { context, calls };
}

function drawn(draw: (context: OffscreenCanvasRenderingContext2D) => void): Call[] {
  const { context, calls } = recording();
  draw(context);
  return calls;
}

const boxOf = ({ args }: Call): Rect => {
  const [left = 0, top = 0, width = 0, height = 0] = args as number[];
  return { left, top, width, height };
};

describe("coverDrawing", () => {
  const fields: Rect[] = [
    { left: 10, top: 20, width: 200, height: 24 },
    { left: 10.4, top: 20.6, width: 33.3, height: 17.7 },
    { left: 0, top: 0, width: 1, height: 1 },
  ];

  test("covers each field whole, a pixel past each edge, at any scale and origin", () => {
    for (const scale of [1, 1.25, 1.5, 2, 3]) {
      for (const origin of [undefined, { left: 7, top: 13 }]) {
        const covers = { rects: fields, viewportWidth: 1000 };
        const fills = drawn(coverDrawing(covers, scale, origin)).filter(
          ({ name }) => name === "fillRect",
        );
        expect(fills).toHaveLength(fields.length);
        fields.forEach((field, index) => {
          const fill = boxOf(fills[index] as Call);
          const left = field.left * scale - (origin?.left ?? 0);
          const top = field.top * scale - (origin?.top ?? 0);
          // A cover may be larger than the field, never smaller: whole pixels around it, and one more.
          expect(fill.left).toBeLessThanOrEqual(left - 1);
          expect(fill.top).toBeLessThanOrEqual(top - 1);
          expect(fill.left + fill.width).toBeGreaterThanOrEqual(left + field.width * scale + 1);
          expect(fill.top + fill.height).toBeGreaterThanOrEqual(top + field.height * scale + 1);
          expect(fill.left).toBeGreaterThan(left - 2);
          expect(fill.left + fill.width).toBeLessThan(left + field.width * scale + 2);
        });
      }
    }
  });

  test("draws its edge inside the cover, and the mark of a masked value where it fits", () => {
    const covers = {
      rects: [
        { left: 10, top: 20, width: 200, height: 24 },
        { left: 10, top: 80, width: 200, height: 4 },
        { left: 300, top: 20, width: 10, height: 24 },
      ],
      viewportWidth: 1000,
    };
    const calls = drawn(coverDrawing(covers, 1));
    const fills = calls.filter(({ name }) => name === "fillRect").map((call) => boxOf(call));
    const edges = calls.filter(({ name }) => name === "strokeRect");
    edges.forEach((edge, index) => {
      const fill = fills[index] as Rect;
      const half = Number(edge.state["lineWidth"]) / 2;
      const line = boxOf(edge);
      expect(line.left - half).toBeGreaterThanOrEqual(fill.left);
      expect(line.top - half).toBeGreaterThanOrEqual(fill.top);
      expect(line.left + line.width + half).toBeLessThanOrEqual(fill.left + fill.width);
      expect(line.top + line.height + half).toBeLessThanOrEqual(fill.top + fill.height);
    });
    // The dots on the wide field only: a thin or a narrow one has no room for them.
    const marks = calls.filter(({ name }) => name === "fillText");
    const [wide] = fills;
    expect(marks.map(({ args }) => args.slice(0, 3))).toEqual([
      [
        "••••",
        (wide?.left ?? 0) + (wide?.width ?? 0) / 2,
        (wide?.top ?? 0) + (wide?.height ?? 0) / 2,
      ],
    ]);
  });
});

describe("highlightDrawing", () => {
  const VIEW = { width: 1000, height: 800 };
  const element = (seen: Framed["seen"], width = 100): Framed => ({
    seen,
    box: { left: 40, top: 50, width, height: RING_MIN_SIDE_PX },
    point: { x: 60, y: 70 },
    viewport: VIEW,
  });

  test("frames the element outside its box, solid when seen, dashed when another covers it", () => {
    for (const [seen, dashed] of [
      ["visible", false],
      ["covered", true],
    ] as const) {
      const calls = drawn(highlightDrawing(element(seen, 20), 2));
      const frame = frameBox(element(seen, 20).box);
      const rects = calls.filter(({ name }) => name === "rect");
      expect(rects.map((call) => boxOf(call))).toContainEqual({
        left: frame.left * 2,
        top: frame.top * 2,
        width: frame.width * 2,
        height: frame.height * 2,
      });
      // The dash set before the frame is stroked.
      const dash = calls.find(({ name }) => name === "setLineDash")?.args[0] as number[];
      expect(dash.length > 0).toBe(dashed);
      expect(calls.some(({ name }) => name === "arc")).toBe(false);
    }
  });

  test("rings where the click landed on a large element only", () => {
    const large = drawn(highlightDrawing(element("visible", RING_MIN_SIDE_PX), 1));
    expect(
      large.filter(({ name }) => name === "arc").map(({ args }) => args.slice(0, 2)),
    ).toContainEqual([60, 70]);
    expect(
      drawn(highlightDrawing({ ...element("visible", RING_MIN_SIDE_PX), point: null }, 1)).some(
        ({ name }) => name === "arc",
      ),
    ).toBe(false);
  });
});
