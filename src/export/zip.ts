// A zip archive whose screenshots are stored as they are, already compressed as PNG or JPEG, and whose text is
// deflated: `steps.html` holds the screenshots again in base64, a third heavier than their bytes, which deflate takes
// back. Stored and deflated entries are what every unzip tool reads, Windows' own included.

export interface ZipEntry {
  readonly name: string;
  readonly data: Uint8Array<ArrayBuffer>;
  /** Whether the entry is deflated: text, not an image already compressed. */
  readonly deflate?: boolean;
}

const LOCAL_HEADER = 0x04_03_4b_50;
const CENTRAL_HEADER = 0x02_01_4b_50;
const END_OF_CENTRAL = 0x06_05_4b_50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
const VERSION = 20;
const UTF8_NAMES = 0x08_00;
const STORED = 0;
const DEFLATED = 8;
// Without ZIP64, which not every unzip tool reads: sizes and offsets are 32-bit, the entry count 16-bit.
const MAX_BYTES = 0xff_ff_ff_ff;
const MAX_ENTRIES = 0xff_ff;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = crc & 1 ? 0xed_b8_83_20 ^ (crc >>> 1) : crc >>> 1;
  }
  return crc;
});

/**
 * `data` compressed as `format` says, written to the stream in one chunk: fed in a blob's small chunks, the same
 * compression takes about a third longer.
 */
export async function deflated(
  data: Uint8Array<ArrayBuffer>,
  format: CompressionFormat,
): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new CompressionStream(format);
  const writer = stream.writable.getWriter();
  const [compressed] = await Promise.all([
    new Response(stream.readable).arrayBuffer(),
    writer.write(data),
    writer.close(),
  ]);
  return new Uint8Array(compressed);
}

/** The CRC-32 a zip entry carries (IEEE 802.3, the one of gzip and PNG). */
export function crc32(data: Uint8Array): number {
  let crc = 0xff_ff_ff_ff;
  for (const byte of data) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
}

/** The date and time fields of a zip entry: MS-DOS format, local time, to the even second. */
function dosTime(date: Date): { readonly time: number; readonly day: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

interface Entry {
  readonly name: Uint8Array<ArrayBuffer>;
  /** The entry's bytes as the archive holds them, deflated or not. */
  readonly data: Uint8Array<ArrayBuffer>;
  readonly method: typeof STORED | typeof DEFLATED;
  readonly size: number;
  readonly crc: number;
  readonly offset: number;
}

/** The header fields a local entry and its central directory record share, from the version needed on. */
function common(view: DataView, at: number, entry: Entry, when: ReturnType<typeof dosTime>): void {
  view.setUint16(at, VERSION, true);
  view.setUint16(at + 2, UTF8_NAMES, true);
  view.setUint16(at + 4, entry.method, true);
  view.setUint16(at + 6, when.time, true);
  view.setUint16(at + 8, when.day, true);
  view.setUint32(at + 10, entry.crc, true);
  view.setUint32(at + 14, entry.data.length, true);
  view.setUint32(at + 18, entry.size, true);
  view.setUint16(at + 22, entry.name.length, true);
}

/** `entry` as the archive holds it at `offset`: deflated when asked and smaller so, else as it is. */
async function packed(
  { name, data, deflate = false }: ZipEntry,
  offset: number,
  encoder: TextEncoder,
): Promise<Entry> {
  const compressed = deflate ? await deflated(data, "deflate-raw") : data;
  const smaller = compressed.length < data.length;
  return {
    name: encoder.encode(name),
    data: smaller ? compressed : data,
    method: smaller ? DEFLATED : STORED,
    size: data.length,
    crc: crc32(data),
    offset,
  };
}

/**
 * The archive as consecutive parts, so that a caller can hand them to a `Blob` without copying the data into one
 * buffer. Names are written in UTF-8 and flagged so; every entry is dated `modified`. An entry to `deflate` is stored
 * as it is when deflate would not make it smaller.
 */
export async function zipParts(
  entries: readonly ZipEntry[],
  modified: Date,
): Promise<Uint8Array<ArrayBuffer>[]> {
  if (entries.length > MAX_ENTRIES) {
    throw new Error(
      `A zip holds at most ${String(MAX_ENTRIES)} files, not ${String(entries.length)}.`,
    );
  }
  const when = dosTime(modified);
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const written: Entry[] = [];
  let offset = 0;
  for (const one of entries) {
    const entry = await packed(one, offset, encoder);
    const header = new DataView(new ArrayBuffer(LOCAL_SIZE));
    header.setUint32(0, LOCAL_HEADER, true);
    common(header, 4, entry, when);
    parts.push(new Uint8Array(header.buffer), entry.name, entry.data);
    written.push(entry);
    offset += LOCAL_SIZE + entry.name.length + entry.data.length;
    if (offset > MAX_BYTES) {
      throw new Error("A zip without ZIP64 holds at most 4 GiB.");
    }
  }
  let size = 0;
  for (const entry of written) {
    const record = new DataView(new ArrayBuffer(CENTRAL_SIZE));
    record.setUint32(0, CENTRAL_HEADER, true);
    record.setUint16(4, VERSION, true);
    common(record, 6, entry, when);
    record.setUint32(42, entry.offset, true);
    parts.push(new Uint8Array(record.buffer), entry.name);
    size += CENTRAL_SIZE + entry.name.length;
  }
  const end = new DataView(new ArrayBuffer(END_SIZE));
  end.setUint32(0, END_OF_CENTRAL, true);
  end.setUint16(8, written.length, true);
  end.setUint16(10, written.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  parts.push(new Uint8Array(end.buffer));
  return parts;
}
