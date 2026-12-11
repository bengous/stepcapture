import { describe, expect, test } from "bun:test";

import { CORNER_PX, EDGE_GAP_PX, nudged, placeOf, pointOf, snapped } from "./snap.ts";

const viewport = { width: 1000, height: 600 };
const size = { width: 200, height: 100 };
const still = { left: 0, top: 0 };
// The room the viewport leaves around the widget, from top to bottom.
const down = viewport.height - size.height - 2 * EDGE_GAP_PX;

describe("pointOf and placeOf", () => {
  test("place the corners at the gap from the edges", () => {
    expect(pointOf({ x: 0, y: 0 }, size, viewport)).toEqual({
      left: EDGE_GAP_PX,
      top: EDGE_GAP_PX,
    });
    expect(pointOf({ x: 1, y: 1 }, size, viewport)).toEqual({
      left: viewport.width - size.width - EDGE_GAP_PX,
      top: viewport.height - size.height - EDGE_GAP_PX,
    });
  });

  test("keep an edge as the widget grows", () => {
    const right = pointOf({ x: 1, y: 0.5 }, { width: 300, height: 100 }, viewport);
    expect(right.left + 300).toBe(viewport.width - EDGE_GAP_PX);
  });

  test("read back the place of a point, kept inside the viewport", () => {
    expect(placeOf(pointOf({ x: 0.25, y: 0.75 }, size, viewport), size, viewport)).toEqual({
      x: 0.25,
      y: 0.75,
    });
    expect(placeOf({ left: -500, top: 5000 }, size, viewport)).toEqual({ x: 0, y: 1 });
  });

  test("put a widget wider than the viewport against its right edge", () => {
    expect(placeOf({ left: 0, top: 0 }, { width: 2000, height: 100 }, viewport).x).toBe(1);
  });
});

const at = (x: number, y: number): { left: number; top: number } =>
  pointOf({ x, y }, size, viewport);

describe("snapped", () => {
  test("sends a dropped widget against the nearest edge, its place along it kept", () => {
    expect(snapped(at(0.1, 0.5), still, size, viewport)).toEqual({ x: 0, y: 0.5 });
    expect(snapped(at(0.5, 0.95), still, size, viewport)).toEqual({ x: 0.5, y: 1 });
  });

  test("puts it in the corner when it lands near one along its edge", () => {
    const nearTop = (CORNER_PX - 4) / down;
    expect(snapped(at(0.02, nearTop), still, size, viewport)).toEqual({ x: 0, y: 0 });
    const offCorner = (CORNER_PX + 40) / down;
    expect(snapped(at(0.02, offCorner), still, size, viewport).y).toBeCloseTo(offCorner);
  });

  test("carries a thrown widget along its throw", () => {
    // Dropped left of centre but thrown right fast: it ends against the right edge.
    expect(snapped(at(0.4, 0.5), { left: 4, top: 0 }, size, viewport).x).toBe(1);
    expect(snapped(at(0.4, 0.5), still, size, viewport).x).not.toBe(1);
  });

  test("carries no throw farther than its longest reach", () => {
    // Thrown hard from the left quarter of a wide viewport: uncapped, it would land past the middle and go right.
    const wide = { width: 2400, height: 2000 };
    const released = { left: 100, top: 950 };
    expect(snapped(released, { left: 10, top: 0 }, size, wide).x).toBe(0);
  });

  test("keeps a throw within the viewport", () => {
    const place = snapped(at(0.5, 0.5), { left: 0, top: -100 }, size, viewport);
    expect(place.y).toBe(0);
    expect(place.x).toBeCloseTo(0.5);
  });
});

describe("nudged", () => {
  test("sends the widget against the edge an arrow points to", () => {
    const place = { x: 0.4, y: 0.6 };
    expect(nudged(place, "ArrowLeft")).toEqual({ x: 0, y: 0.6 });
    expect(nudged(place, "ArrowRight")).toEqual({ x: 1, y: 0.6 });
    expect(nudged(place, "ArrowUp")).toEqual({ x: 0.4, y: 0 });
    expect(nudged(place, "ArrowDown")).toEqual({ x: 0.4, y: 1 });
    expect(nudged(place, "Enter")).toBeNull();
  });
});
