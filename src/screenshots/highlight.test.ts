import { describe, expect, test } from "bun:test";

import type { Highlight } from "../export/session.ts";
import type { FieldsReport, Located } from "../messages.ts";
import { RING_MIN_SIDE_PX, frameBox, highlightOf, isFramed, showsRing } from "./highlight.ts";

const VIEW = { width: 1000, height: 800 };
const BOX = { left: 200, top: 300, width: 400, height: 100 };
const top = (frames: FieldsReport["frames"] = []): FieldsReport => ({
  viewport: VIEW,
  fields: [],
  frames,
});
const located = (overrides: Partial<Located> = {}): Located => ({
  seen: "visible",
  box: { left: 10, top: 20, width: 100, height: 30 },
  point: { x: 15, y: 25 },
  viewport: VIEW,
  placed: true,
  ...overrides,
});

const framed = (width: number, height: number, seen: Highlight["seen"] = "visible"): Highlight => ({
  seen,
  box: { left: 0, top: 0, width, height },
  point: { x: 1, y: 1 },
  viewport: VIEW,
});

describe("isFramed and showsRing", () => {
  test("frames an element seen or covered, never one gone or not placed", () => {
    expect(isFramed(framed(10, 10))).toBe(true);
    expect(isFramed(framed(10, 10, "covered"))).toBe(true);
    expect(isFramed({ seen: "gone", box: null, point: null, viewport: VIEW })).toBe(false);
    expect(isFramed({ seen: "unplaced", box: null, point: null, viewport: VIEW })).toBe(false);
    expect(isFramed(null)).toBe(false);
  });

  test("frames nothing in a viewport with no size to scale by", () => {
    expect(isFramed({ ...framed(10, 10), viewport: { width: 0, height: 600 } })).toBe(false);
    expect(isFramed({ ...framed(10, 10), viewport: { width: 800, height: 0 } })).toBe(false);
  });

  test("rings the click only on an element large on both sides", () => {
    expect(showsRing(framed(RING_MIN_SIDE_PX, RING_MIN_SIDE_PX))).toBe(true);
    expect(showsRing(framed(RING_MIN_SIDE_PX - 1, 500))).toBe(false);
    expect(showsRing(framed(500, RING_MIN_SIDE_PX - 1))).toBe(false);
    expect(showsRing({ ...framed(500, 500), point: null })).toBe(false);
  });

  test("draws the frame outside the element", () => {
    const outer = frameBox(BOX);
    expect(outer.left).toBeLessThan(BOX.left);
    expect(outer.left + outer.width).toBeGreaterThan(BOX.left + BOX.width);
    expect(outer.top).toBeLessThan(BOX.top);
    expect(outer.top + outer.height).toBeGreaterThan(BOX.top + BOX.height);
  });
});

describe("highlightOf", () => {
  test("keeps a box its recorder placed in the top frame's viewport", () => {
    expect(highlightOf(located(), null, { top: top(), others: [] })).toEqual({
      seen: "visible",
      box: { left: 10, top: 20, width: 100, height: 30 },
      point: { x: 15, y: 25 },
      viewport: VIEW,
    });
  });

  test("falls back on what a typed field's step said when its frame did not answer", () => {
    const sent = located({ seen: "covered" });
    expect(highlightOf(null, sent, { top: top(), others: [] })?.seen).toBe("covered");
  });

  test("says gone when the frame did not answer and nothing was sent", () => {
    expect(highlightOf(null, null, { top: top(), others: [] })).toEqual({
      seen: "gone",
      box: null,
      point: null,
      viewport: VIEW,
    });
    expect(highlightOf(null, null, null)).toBeNull();
  });

  test("keeps no box for an element gone", () => {
    expect(highlightOf(located({ seen: "gone" }), null, null)?.box).toBeNull();
  });

  test("places a box measured in a frame of another origin in the one frame box of its size", () => {
    const inner = located({ placed: false, viewport: { width: 400, height: 100 } });
    const measured = { top: top([{ box: BOX, clip: BOX }]), others: [] };
    expect(highlightOf(inner, null, measured)).toEqual({
      seen: "visible",
      box: { left: 210, top: 320, width: 100, height: 30 },
      point: { x: 215, y: 325 },
      viewport: VIEW,
    });
  });

  test("does not place it when no frame box or several have its size", () => {
    const inner = located({ placed: false, viewport: { width: 400, height: 100 } });
    const twice = top([
      { box: BOX, clip: BOX },
      { box: { ...BOX, top: 500 }, clip: { ...BOX, top: 500 } },
    ]);
    expect(highlightOf(inner, null, { top: twice, others: [] })?.seen).toBe("unplaced");
    expect(highlightOf(inner, null, { top: top(), others: [] })?.seen).toBe("unplaced");
    expect(highlightOf(inner, null, { top: top(), others: [] })?.box).toBeNull();
  });
});
