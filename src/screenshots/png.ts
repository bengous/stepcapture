// A PNG writer for the images the service worker redraws, pure but for `CompressionStream`: Chromium's canvas encodes
// a PNG with a fast filter and compression, about one and a half times the size of the capture it redraws. Each row
// here takes the filter that leaves it the smallest bytes (the sum of their distances to zero, as libpng chooses), and
// an image every pixel of which is opaque, as a screenshot is, is written without its alpha channel.

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xed_b8_83_20 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xff_ff_ff_ff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index += 1) {
    out[4 + index] = type.codePointAt(index) ?? 0;
  }
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * Writes the row under filter `type` (0 none, 1 sub, 2 up, 3 average, 4 paeth) into `out`, and gives the sum of the
 * filtered bytes' distances to zero, which is smallest for the filter that compresses best. One loop per filter: this
 * runs on millions of bytes per image.
 */
function filterRow(
  type: number,
  row: Uint8Array,
  above: Uint8Array,
  channels: number,
  out: Uint8Array,
): number {
  const length = row.length;
  let sum = 0;
  for (let index = 0; index < length; index += 1) {
    const value = row[index] as number;
    let predicted = 0;
    if (type === 1) {
      predicted = index >= channels ? (row[index - channels] as number) : 0;
    } else if (type === 2) {
      predicted = above[index] as number;
    } else if (type === 3) {
      predicted =
        ((index >= channels ? (row[index - channels] as number) : 0) + (above[index] as number)) >>>
        1;
    } else if (type === 4) {
      const left = index >= channels ? (row[index - channels] as number) : 0;
      const up = above[index] as number;
      const upLeft = index >= channels ? (above[index - channels] as number) : 0;
      const toLeft = Math.abs(up - upLeft);
      const toUp = Math.abs(left - upLeft);
      const toUpLeft = Math.abs(left + up - 2 * upLeft);
      predicted = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
    }
    const byte = (value - predicted) & 0xff;
    out[index] = byte;
    sum += byte < 128 ? byte : 256 - byte;
  }
  return sum;
}

/** The image's rows as PNG writes them before compression: each its filter's byte, then its filtered bytes. */
export function filtered(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): { readonly data: Uint8Array<ArrayBuffer>; readonly channels: 3 | 4 } {
  let opaque = true;
  for (let index = 3; index < rgba.length; index += 4) {
    if (rgba[index] !== 255) {
      opaque = false;
      break;
    }
  }
  const channels = opaque ? 3 : 4;
  const stride = width * channels;
  const data = new Uint8Array(height * (stride + 1));
  const candidates = Array.from({ length: 5 }, () => new Uint8Array(stride));
  let above = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    if (opaque) {
      const start = y * width * 4;
      for (let x = 0; x < width; x += 1) {
        row[x * 3] = rgba[start + x * 4] as number;
        row[x * 3 + 1] = rgba[start + x * 4 + 1] as number;
        row[x * 3 + 2] = rgba[start + x * 4 + 2] as number;
      }
    } else {
      row.set(rgba.subarray(y * stride, (y + 1) * stride));
    }
    let best = 0;
    let bestCost = Number.POSITIVE_INFINITY;
    for (let type = 0; type < 5; type += 1) {
      const rowCost = filterRow(type, row, above, channels, candidates[type] as Uint8Array);
      if (rowCost < bestCost) {
        best = type;
        bestCost = rowCost;
      }
    }
    data[y * (stride + 1)] = best;
    data.set(candidates[best] as Uint8Array, y * (stride + 1) + 1);
    [above, row] = [row, above];
  }
  return { data, channels };
}

/** The image, RGBA pixels row after row as a canvas gives them, as PNG bytes. */
export async function pngOf(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const { data, channels } = filtered(rgba, width, height);
  const compressed = new Uint8Array(
    await new Response(
      new Blob([data]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = channels === 3 ? 2 : 6;
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", header),
    chunk("IDAT", compressed),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
