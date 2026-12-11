import { describe, expect, test } from "bun:test";
import { inflateSync } from "node:zlib";

import { filtered, pngOf } from "./png.ts";

/** Undoes the filters, as a PNG reader does, back to the image's bytes. */
function unfiltered(data: Uint8Array, width: number, height: number, channels: number): number[] {
  const stride = width * channels;
  const out: number[] = [];
  let above = Array.from({ length: stride }, () => 0);
  for (let y = 0; y < height; y += 1) {
    const type = data[y * (stride + 1)];
    const row: number[] = [];
    for (let index = 0; index < stride; index += 1) {
      const raw = data[y * (stride + 1) + 1 + index] ?? 0;
      const left = index >= channels ? (row[index - channels] ?? 0) : 0;
      const up = above[index] ?? 0;
      const upLeft = index >= channels ? (above[index - channels] ?? 0) : 0;
      const estimate = left + up - upLeft;
      const [toLeft, toUp, toUpLeft] = [left, up, upLeft].map((one) => Math.abs(estimate - one));
      const paeth =
        (toLeft ?? 0) <= (toUp ?? 0) && (toLeft ?? 0) <= (toUpLeft ?? 0)
          ? left
          : (toUp ?? 0) <= (toUpLeft ?? 0)
            ? up
            : upLeft;
      const predicted = [0, left, up, (left + up) >>> 1, paeth][type ?? 0] ?? 0;
      row.push((raw + predicted) & 0xff);
    }
    out.push(...row);
    above = row;
  }
  return out;
}

/** A small image with flat parts, gradients and noise, so that each filter wins somewhere. */
function picture(width: number, height: number, alpha: (x: number, y: number) => number) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      const at = (y * width + x) * 4;
      rgba[at] = y < height / 3 ? 240 : (x * 7) & 0xff;
      rgba[at + 1] = y < height / 3 ? 240 : (y * 5) & 0xff;
      rgba[at + 2] = y > (2 * height) / 3 ? seed & 0xff : 30;
      rgba[at + 3] = alpha(x, y);
    }
  }
  return rgba;
}

describe("pngOf", () => {
  test("writes an opaque image as RGB, whose pixels read back the same", async () => {
    const [width, height] = [37, 23];
    const rgba = picture(width, height, () => 255);
    const png = await pngOf(rgba, width, height);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(png.buffer);
    expect([view.getUint32(16), view.getUint32(20), png[24], png[25]]).toEqual([
      width,
      height,
      8,
      2,
    ]);
    const length = view.getUint32(33);
    const idat = png.subarray(41, 41 + length);
    const rows = inflateSync(idat);
    const rgb = [...rgba].filter((_, index) => index % 4 !== 3);
    expect(unfiltered(rows, width, height, 3)).toEqual(rgb);
  });

  test("keeps the alpha channel of an image that is not opaque", async () => {
    const [width, height] = [9, 6];
    const rgba = picture(width, height, (x, y) => (x + y) * 10);
    const { data, channels } = filtered(rgba, width, height);
    expect(channels).toBe(4);
    expect(unfiltered(data, width, height, 4)).toEqual([...rgba]);
    const png = await pngOf(rgba, width, height);
    expect(png[25]).toBe(6);
  });

  test("chooses, row by row, more than one filter on a varied image", () => {
    const { data } = filtered(
      picture(64, 30, () => 255),
      64,
      30,
    );
    const types = new Set(Array.from({ length: 30 }, (_, y) => data[y * (64 * 3 + 1)]));
    expect(types.size).toBeGreaterThan(1);
  });
});
