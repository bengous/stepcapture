import { describe, expect, test } from "bun:test";
import { crc32, inflateSync } from "node:zlib";

import { filtered, paeth as writersPaeth, pngOf } from "./png.ts";

interface Chunk {
  readonly type: string;
  readonly data: Uint8Array;
  readonly crcHolds: boolean;
}

/** The file's chunks, in order, each with whether its CRC is the one a PNG reader computes; throws past the end. */
function chunksOf(png: Uint8Array): Chunk[] {
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: Chunk[] = [];
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at);
    if (at + 12 + length > png.length) {
      throw new Error(`chunk at ${String(at)} runs past the file`);
    }
    const typed = png.subarray(at + 4, at + 8 + length);
    chunks.push({
      type: new TextDecoder().decode(typed.subarray(0, 4)),
      data: typed.subarray(4),
      crcHolds: view.getUint32(at + 8 + length) === crc32(typed),
    });
    at += 12 + length;
  }
  return chunks;
}

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const [toLeft, toUp, toUpLeft] = [left, up, upLeft].map((one) => Math.abs(estimate - one));
  if ((toLeft ?? 0) <= (toUp ?? 0) && (toLeft ?? 0) <= (toUpLeft ?? 0)) {
    return left;
  }
  return (toUp ?? 0) <= (toUpLeft ?? 0) ? up : upLeft;
}

/** Undoes the filters, as a PNG reader does, written here from the specification: the image's bytes. */
function unfiltered(data: Uint8Array, width: number, height: number, channels: number): number[] {
  const stride = width * channels;
  const out: number[] = [];
  let above = Array.from({ length: stride }, () => 0);
  for (let y = 0; y < height; y += 1) {
    const type = data[y * (stride + 1)] ?? 0;
    const row: number[] = [];
    for (let index = 0; index < stride; index += 1) {
      const raw = data[y * (stride + 1) + 1 + index] ?? 0;
      const left = index >= channels ? (row[index - channels] ?? 0) : 0;
      const up = above[index] ?? 0;
      const upLeft = index >= channels ? (above[index - channels] ?? 0) : 0;
      const predicted = [0, left, up, (left + up) >>> 1, paeth(left, up, upLeft)][type] ?? 0;
      row.push((raw + predicted) & 0xff);
    }
    out.push(...row);
    above = row;
  }
  return out;
}

/** An opaque image whose three channels are `value(x, y)`. */
function image(width: number, height: number, value: (x: number, y: number) => number) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rgba.fill(value(x, y), (y * width + x) * 4, (y * width + x) * 4 + 3);
      rgba[(y * width + x) * 4 + 3] = 255;
    }
  }
  return rgba;
}

const rgbOf = (rgba: Uint8ClampedArray): number[] =>
  [...rgba].filter((_, index) => index % 4 !== 3);

// Steps across that alternate small and large, and a medium step down: Paeth predicts from the nearer neighbour.
const across = (x: number): number => Math.floor(x / 2) * 13 + (x % 2);

describe("paeth", () => {
  test("predicts as the specification does, ties included", () => {
    const values = [0, 1, 2, 3, 4, 6, 9, 12, 128, 254, 255];
    for (const left of values) {
      for (const up of values) {
        for (const upLeft of values) {
          expect(writersPaeth(left, up, upLeft)).toBe(paeth(left, up, upLeft));
        }
      }
    }
  });
});

describe("filtered", () => {
  test.each([
    ["none, on a black image", 0, () => 0],
    [
      "sub, on a ramp across, its rows alternately raised",
      1,
      (x: number, y: number) => x * 3 + (y % 2) * 120,
    ],
    ["up, on a ramp down across stripes", 2, (x: number, y: number) => (x % 2) * 80 + y * 3 + 10],
    ["paeth, on steps across and down", 4, (x: number, y: number) => across(x) + y * 6],
  ] as const)("chooses %s, and reads back the same", (_, filter, value) => {
    const [width, height] = [16, 12];
    const rgba = image(width, height, value);
    const { data, channels } = filtered(rgba, width, height);
    expect(channels).toBe(3);
    const chosen = Array.from({ length: height - 1 }, (__, y) => data[(y + 1) * (width * 3 + 1)]);
    expect(new Set(chosen)).toEqual(new Set([filter]));
    expect(unfiltered(data, width, height, 3)).toEqual(rgbOf(rgba));
  });

  test("reads back the same colours whatever the filters chose, ties of Paeth's neighbours included", () => {
    // Steps across and a ramp down, each channel its own: a channel read for another shows, and Paeth meets ties.
    const [width, height] = [24, 40];
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let at = 0; at < width * height; at += 1) {
      const [x, y] = [at % width, Math.floor(at / width)];
      for (let channel = 0; channel < 3; channel += 1) {
        rgba[at * 4 + channel] = (across(x) * (channel + 1) + y * 6 * (3 - channel)) % 256;
      }
      rgba[at * 4 + 3] = 255;
    }
    const { data, channels } = filtered(rgba, width, height);
    const chosen = Array.from({ length: height }, (_, y) => data[y * (width * 3 + 1)]);
    expect(chosen).toContain(4);
    expect(unfiltered(data, width, height, channels)).toEqual(rgbOf(rgba));
  });

  test("keeps the alpha channel of an image that is not opaque", () => {
    const [width, height] = [9, 6];
    const rgba = image(width, height, (x, y) => x * 20 + y);
    for (let index = 3; index < rgba.length; index += 8) {
      rgba[index] = 100;
    }
    const { data, channels } = filtered(rgba, width, height);
    expect(channels).toBe(4);
    expect(unfiltered(data, width, height, 4)).toEqual([...rgba]);
  });
});

describe("pngOf", () => {
  test("writes a file a reader takes: its chunks in order, each CRC right, IEND last and empty", async () => {
    const [width, height] = [23, 17];
    const rgba = image(width, height, (x, y) => across(x) + y * 6);
    const chunks = chunksOf(await pngOf(rgba, width, height));
    expect(chunks.map(({ type }) => type)).toEqual(["IHDR", "IDAT", "IEND"]);
    expect(chunks.every(({ crcHolds }) => crcHolds)).toBe(true);
    expect(chunks.at(-1)?.data.length).toBe(0);
    const header = chunks[0]?.data ?? new Uint8Array(0);
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    expect([
      view.getUint32(0),
      view.getUint32(4),
      header[8],
      header[9],
      header[10],
      header[11],
      header[12],
    ]).toEqual([width, height, 8, 2, 0, 0, 0]);
    const rows = inflateSync(chunks[1]?.data ?? new Uint8Array(0));
    expect(unfiltered(rows, width, height, 3)).toEqual(rgbOf(rgba));
  });

  test("writes an image that is not opaque with its alpha channel", async () => {
    const rgba = image(4, 3, () => 9);
    rgba[3] = 0;
    const [header] = chunksOf(await pngOf(rgba, 4, 3));
    expect(header?.data[9]).toBe(6);
  });
});
