// A PNG writer for the framed copies the export draws, pure but for `CompressionStream`: Chromium's canvas encodes a
// PNG markedly heavier than its own capture of the same pixels. An image every pixel of which is opaque, as a
// screenshot is, is written without its alpha channel, and each row takes its filter by libpng's rule (the smallest
// sum of the filtered bytes' distances to zero), which is not always the smallest file: on flat screens no filter at
// all can do as well. Keep it this small: it is there to bring a redrawn screenshot back to its capture's weight.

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

/** A filtered byte's distance to zero, read as a signed byte. */
function distance(byte: number): number {
  return byte < 128 ? byte : 256 - byte;
}

function paeth(left: number, up: number, upLeft: number): number {
  const toLeft = Math.abs(up - upLeft);
  const toUp = Math.abs(left - upLeft);
  const toUpLeft = Math.abs(left + up - 2 * upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) {
    return left;
  }
  return toUp <= toUpLeft ? up : upLeft;
}

/** Every how many bytes of a row its filter's cost is sampled: enough to pick as libpng does, at a fraction of the work. */
const SAMPLE_EVERY = 4;

/**
 * The filter libpng would pick for a row (0 none, 1 sub, 2 up, 3 average, 4 paeth): the one whose filtered bytes have
 * the smallest sum of distances to zero, summed over a sample of them. `row` and `above` start with a pixel of zeros,
 * the left neighbour of the row's first pixel.
 */
function bestFilter(row: Uint8Array, above: Uint8Array, channels: number): number {
  let [none, sub, up, average, byPaeth] = [0, 0, 0, 0, 0];
  for (let index = channels; index < row.length; index += SAMPLE_EVERY) {
    const value = row[index] ?? 0;
    const left = row[index - channels] ?? 0;
    const over = above[index] ?? 0;
    const overLeft = above[index - channels] ?? 0;
    none += distance(value);
    sub += distance((value - left) & 0xff);
    up += distance((value - over) & 0xff);
    average += distance((value - ((left + over) >>> 1)) & 0xff);
    byPaeth += distance((value - paeth(left, over, overLeft)) & 0xff);
  }
  const sums = [none, sub, up, average, byPaeth];
  return sums.indexOf(Math.min(...sums));
}

/** Writes `row` filtered by `filter` into `out`, which holds its bytes without the leading pixel of zeros. */
function writeFiltered(
  row: Uint8Array,
  above: Uint8Array,
  channels: number,
  filter: number,
  out: Uint8Array,
): void {
  if (filter === 0) {
    out.set(row.subarray(channels));
    return;
  }
  for (let index = channels; index < row.length; index += 1) {
    const value = row[index] ?? 0;
    const left = row[index - channels] ?? 0;
    const over = above[index] ?? 0;
    let prediction = left;
    if (filter === 2) {
      prediction = over;
    } else if (filter === 3) {
      prediction = (left + over) >>> 1;
    } else if (filter === 4) {
      prediction = paeth(left, over, above[index - channels] ?? 0);
    }
    out[index - channels] = (value - prediction) & 0xff;
  }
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
  let above = new Uint8Array(channels + stride);
  let row = new Uint8Array(channels + stride);
  for (let y = 0; y < height; y += 1) {
    const line = rgba.subarray(y * width * 4, (y + 1) * width * 4);
    if (opaque) {
      for (let x = 0; x < width; x += 1) {
        row[3 + x * 3] = line[x * 4] ?? 0;
        row[3 + x * 3 + 1] = line[x * 4 + 1] ?? 0;
        row[3 + x * 3 + 2] = line[x * 4 + 2] ?? 0;
      }
    } else {
      row.set(line, 4);
    }
    const filter = bestFilter(row, above, channels);
    const start = y * (stride + 1);
    data[start] = filter;
    writeFiltered(row, above, channels, filter, data.subarray(start + 1, start + 1 + stride));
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
