// Reads an export zip for the developer tools and the checks: its entries by name, each checked against its CRC-32.
// It reads what the extension writes, stored and deflated entries; another compression is refused, with why.
import { inflateRawSync } from "node:zlib";

const END_OF_CENTRAL = 0x06_05_4b_50;
const CENTRAL_HEADER = 0x02_01_4b_50;
const LOCAL_HEADER = 0x04_03_4b_50;
const END_SIZE = 22;
const STORED = 0;
const DEFLATED = 8;

function endRecord(view: DataView): number {
  for (let at = view.byteLength - END_SIZE; at >= 0; at -= 1) {
    if (view.getUint32(at, true) === END_OF_CENTRAL) {
      return at;
    }
  }
  throw new Error("Not a zip: no end of central directory.");
}

/** Every entry of the zip by its name in the archive. */
export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = endRecord(view);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries = new Map<string, Uint8Array>();
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(at, true) !== CENTRAL_HEADER) {
      throw new Error(`Not a zip: central record ${String(index)} is missing.`);
    }
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const skipped = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + skipped;
    if (view.getUint32(local, true) !== LOCAL_HEADER) {
      throw new Error(`Not a zip: the entry ${name} has no local header.`);
    }
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = bytes.subarray(start, start + packedSize);
    let data: Uint8Array;
    if (method === STORED) {
      data = packed;
    } else if (method === DEFLATED) {
      data = inflateRawSync(packed);
    } else {
      throw new Error(
        `The entry ${name} is compressed with method ${String(method)}, which Stepcapture never writes. Give its steps.json instead.`,
      );
    }
    if (data.length !== size) {
      throw new Error(
        `The entry ${name} does not hold the size its record says: the zip is damaged.`,
      );
    }
    if (Bun.hash.crc32(data) !== crc) {
      throw new Error(`The entry ${name} does not match its CRC-32: the zip is damaged.`);
    }
    entries.set(name, data);
  }
  return entries;
}

/** An export's `steps.json` text, from the zip the extension wrote or from a `steps.json` extracted from it. */
export async function exportedJson(path: string): Promise<string> {
  if (path.endsWith(".json")) {
    return Bun.file(path).text();
  }
  if (!path.endsWith(".zip")) {
    throw new Error(`Give the export's .zip or its steps.json, not ${path}.`);
  }
  const entries = readZip(await Bun.file(path).bytes());
  const json = entries.get("steps.json");
  if (json === undefined) {
    throw new Error(`${path} holds no steps.json at its root: ${[...entries.keys()].join(", ")}.`);
  }
  return new TextDecoder().decode(json);
}
