import { describe, expect, test } from "bun:test";

import { coversOf } from "./covers.ts";
import type { FieldsReport } from "./messages.ts";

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

  test("adds the top frame's fields sent with a step", () => {
    const top: FieldsReport = { viewport, fields: [], frames: [] };
    const sent: FieldsReport = { viewport, fields: [field(5, 5)], frames: [] };
    expect(coversOf([{ top, others: [] }], true, sent)?.rects).toHaveLength(1);
    expect(coversOf([{ top: null, others: [] }], true, sent)?.rects).toHaveLength(1);
  });

  test("drops a field sent with a step that the top frame said, at any moment, the capture cannot show", () => {
    const sent: FieldsReport = { viewport, fields: [field(5, 5), field(50, 50)], frames: [] };
    const still: FieldsReport = { viewport, fields: [], frames: [], gone: [] };
    const gone: FieldsReport = { viewport, fields: [], frames: [], gone: [1] };
    expect(coversOf([{ top: still, others: [] }], true, sent)?.rects).toHaveLength(2);
    expect(
      coversOf(
        [
          { top: still, others: [] },
          { top: gone, others: [] },
        ],
        true,
        sent,
      )?.rects,
    ).toEqual([{ left: 5, top: 5, width: 100, height: 20 }]);
  });
});
