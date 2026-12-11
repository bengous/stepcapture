import { describe, expect, test } from "bun:test";

import type { FieldsReport } from "../messages.ts";
import { coversOf } from "./covers.ts";

const viewport = { width: 1000, height: 800 };
const field = (left: number, top: number, secret = false): FieldsReport["fields"][number] => ({
  left,
  top,
  width: 100,
  height: 20,
  secret,
});
const frameBox = { left: 200, top: 300, width: 400, height: 100 };

describe("coversOf", () => {
  test("covers every field with the mask, a password shown in clear only without", () => {
    const top: FieldsReport = {
      viewport,
      fields: [field(10, 10), field(10, 50, true)],
      frames: [],
    };
    expect(coversOf([{ top, others: [] }], true)?.rects).toHaveLength(2);
    expect(coversOf([{ top, others: [] }], false)?.rects).toEqual([
      { left: 10, top: 50, width: 100, height: 20 },
    ]);
  });

  test("says nothing is known when the top frame never answered", () => {
    expect(coversOf([{ top: null, others: [] }], true)).toBeNull();
  });

  test("places a frame of another origin in the frame box of its size, cut to the box", () => {
    const top: FieldsReport = {
      viewport,
      fields: [],
      frames: [{ box: frameBox, clip: { ...frameBox, height: 50 } }],
    };
    const inner: FieldsReport = {
      viewport: { width: 400, height: 100 },
      fields: [field(10, 40)],
      frames: [],
    };
    expect(coversOf([{ top, others: [inner] }], true)?.rects).toEqual([
      { left: 210, top: 340, width: 100, height: 10 },
    ]);
  });

  test("places no report in a box drawn turned, even of its size: covered whole with the mask", () => {
    const top: FieldsReport = {
      viewport,
      fields: [],
      frames: [{ box: frameBox, clip: frameBox, transformed: true }],
    };
    const inner: FieldsReport = {
      viewport: { width: 400, height: 100 },
      fields: [field(10, 40)],
      frames: [],
    };
    expect(coversOf([{ top, others: [inner] }], true)?.rects).toEqual([frameBox]);
    expect(coversOf([{ top, others: [inner] }], false)?.rects).toEqual([]);
  });

  test("without the mask, covers a box drawn turned whole when a frame of another origin shows a password", () => {
    const plain = { ...frameBox, top: 500 };
    const top: FieldsReport = {
      viewport,
      fields: [],
      frames: [
        { box: frameBox, clip: frameBox, transformed: true },
        { box: plain, clip: plain },
      ],
    };
    // The password's report fits the plain box, of its size: it may as well be the turned frame's.
    const inner: FieldsReport = {
      viewport: { width: 400, height: 100 },
      fields: [field(10, 40, true)],
      frames: [],
    };
    expect(coversOf([{ top, others: [inner] }], false)?.rects).toEqual([
      { left: 210, top: 540, width: 100, height: 20 },
      frameBox,
    ]);
  });

  test("places a frame only in a box of both its width and its height", () => {
    const narrow = { ...frameBox, top: 500, width: 300 };
    const top: FieldsReport = {
      viewport,
      fields: [],
      frames: [
        { box: frameBox, clip: frameBox },
        { box: narrow, clip: narrow },
      ],
    };
    const inner: FieldsReport = {
      viewport: { width: 400, height: 100 },
      fields: [field(0, 0)],
      frames: [],
    };
    // The narrow box of the same height is not the frame's: covered whole, as a box no report fits.
    expect(coversOf([{ top, others: [inner] }], true)?.rects).toEqual([
      { left: 200, top: 300, width: 100, height: 20 },
      narrow,
    ]);
    expect(coversOf([{ top, others: [inner] }], false)?.rects).toEqual([]);
  });

  test("places a frame in each frame box of its size", () => {
    const top: FieldsReport = {
      viewport,
      fields: [],
      frames: [
        { box: frameBox, clip: frameBox },
        { box: { ...frameBox, top: 500 }, clip: { ...frameBox, top: 500 } },
      ],
    };
    const inner: FieldsReport = {
      viewport: { width: 400, height: 100 },
      fields: [field(0, 0)],
      frames: [],
    };
    expect(coversOf([{ top, others: [inner] }], true)?.rects.map(({ top: y }) => y)).toEqual([
      300, 500,
    ]);
  });

  test("covers whole, with the mask, a frame box no report fits", () => {
    const top: FieldsReport = { viewport, fields: [], frames: [{ box: frameBox, clip: frameBox }] };
    expect(coversOf([{ top, others: [] }], true)?.rects).toEqual([frameBox]);
    expect(coversOf([{ top, others: [] }], false)?.rects).toEqual([]);
  });

  test("covers every frame box when a frame that shows a value fits none", () => {
    const top: FieldsReport = { viewport, fields: [], frames: [{ box: frameBox, clip: frameBox }] };
    const matching: FieldsReport = {
      viewport: { width: 400, height: 100 },
      fields: [],
      frames: [],
    };
    const lost: FieldsReport = {
      viewport: { width: 300, height: 90 },
      fields: [field(0, 0, true)],
      frames: [],
    };
    expect(coversOf([{ top, others: [matching, lost] }], false)?.rects).toEqual([frameBox]);
  });

  test("a frame drawn at no size, which shows nothing, does not have every frame box covered", () => {
    const top: FieldsReport = { viewport, fields: [], frames: [{ box: frameBox, clip: frameBox }] };
    const matching: FieldsReport = {
      viewport: { width: 400, height: 100 },
      fields: [],
      frames: [],
    };
    for (const size of [
      { width: 0, height: 90 },
      { width: 300, height: 0 },
    ]) {
      const hidden: FieldsReport = { viewport: size, fields: [field(0, 0, true)], frames: [] };
      expect(coversOf([{ top, others: [matching, hidden] }], false)?.rects).toEqual([]);
    }
  });

  test("follows a frame that would hold itself eight frames deep, the top's included, then covers it whole", () => {
    const top: FieldsReport = { viewport, fields: [], frames: [{ box: frameBox, clip: frameBox }] };
    const inner = { left: 0, top: 0, width: 400, height: 100 };
    const looped: FieldsReport = {
      viewport: { width: 400, height: 100 },
      fields: [field(10, 40)],
      frames: [{ box: inner, clip: inner }],
    };
    const rects = coversOf([{ top, others: [looped] }], true)?.rects ?? [];
    const placed = { left: 210, top: 340, width: 100, height: 20 };
    expect(rects.filter((rect) => rect.width === placed.width)).toEqual(
      Array.from({ length: 7 }, () => placed),
    );
    expect(rects.filter((rect) => rect.width !== placed.width)).toEqual([frameBox]);
  });

  test("adds the top frame's fields sent with a step", () => {
    const top: FieldsReport = { viewport, fields: [], frames: [] };
    const sent: FieldsReport = { viewport, fields: [field(5, 5)], frames: [] };
    expect(coversOf([{ top, others: [] }], true, [sent])?.rects).toHaveLength(1);
    expect(coversOf([{ top: null, others: [] }], true, [sent])?.rects).toHaveLength(1);
  });
});
