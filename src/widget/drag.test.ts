import { describe, expect, test } from "bun:test";

import { Drag } from "./drag.ts";
import type { Draggable } from "./drag.ts";
import type { Point } from "./snap.ts";

/** A widget of 200 by 100 at (500, 300) in a viewport of 1000 by 800, recording what the drag does to it. */
function widget(): { readonly drag: Drag; readonly moves: Point[]; readonly drops: Point[][] } {
  let at: Point = { left: 500, top: 300 };
  const moves: Point[] = [];
  const drops: Point[][] = [];
  const draggable: Draggable = {
    at: () => at,
    moveTo: (point) => {
      at = point;
      moves.push(point);
    },
    size: () => ({ width: 200, height: 100 }),
    viewport: () => ({ width: 1000, height: 800 }),
    lifted: () => {},
    dropped: (point, velocity) => {
      drops.push([point, velocity]);
    },
  };
  const captured = new Set<number>();
  const capture = {
    setPointerCapture: (id: number) => captured.add(id),
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => captured.delete(id),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the drag uses only the pointer capture of its element.
  return { drag: new Drag(capture as unknown as Element, draggable), moves, drops };
}

/** A pointer event of the first pointer at `x`, `y`, at `at` milliseconds. */
function pointer(type: string, x: number, y: number, at: number): PointerEvent {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the drag reads only these fields.
  return {
    type,
    button: 0,
    pointerId: 1,
    clientX: x,
    clientY: y,
    timeStamp: at,
  } as unknown as PointerEvent;
}

describe("a press on the widget", () => {
  test("is a click while it stays within a few pixels", () => {
    const { drag, moves, drops } = widget();
    drag.down(pointer("pointerdown", 100, 100, 0));
    drag.move(pointer("pointermove", 103, 102, 10));
    drag.up(pointer("pointerup", 103, 102, 20));
    expect(moves).toEqual([]);
    expect(drops).toEqual([]);
    expect(drag.wasDrag()).toBe(false);
  });

  test("carries the widget under the pointer once it moves farther, kept inside the viewport", () => {
    const { drag, moves } = widget();
    drag.down(pointer("pointerdown", 100, 100, 0));
    drag.move(pointer("pointermove", 110, 100, 10));
    expect(drag.dragging).toBe(true);
    expect(moves.at(-1)).toEqual({ left: 510, top: 300 });
    drag.move(pointer("pointermove", -600, 100, 20));
    expect(moves.at(-1)).toEqual({ left: 0, top: 300 });
    drag.move(pointer("pointermove", 500, 1000, 30));
    expect(moves.at(-1)).toEqual({ left: 800, top: 700 });
  });

  test("is thrown at the speed of its last moves only", () => {
    const { drag, drops } = widget();
    drag.down(pointer("pointerdown", 100, 100, 0));
    // A slow start, then a fast last move: the throw is read over the last moves, not from the press.
    drag.move(pointer("pointermove", 110, 100, 100));
    drag.move(pointer("pointermove", 400, 100, 200));
    drag.up(pointer("pointerup", 420, 100, 210));
    expect(drops[0]?.[1]).toEqual({ left: 2, top: 0 });
  });

  test("dropped by the browser is not thrown", () => {
    const { drag, drops } = widget();
    drag.down(pointer("pointerdown", 100, 100, 0));
    drag.move(pointer("pointermove", 400, 100, 20));
    drag.up(pointer("pointercancel", 420, 100, 30));
    expect(drops[0]?.[1]).toEqual({ left: 0, top: 0 });
  });

  test("makes the click that ends a drag ignored once", () => {
    const { drag } = widget();
    drag.down(pointer("pointerdown", 100, 100, 0));
    drag.move(pointer("pointermove", 200, 100, 20));
    drag.up(pointer("pointerup", 200, 100, 30));
    expect(drag.wasDrag()).toBe(true);
    expect(drag.wasDrag()).toBe(false);
  });
});
