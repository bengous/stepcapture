// The protections of the export's images and zip: the framed copy drawn from the step's highlight, the PNG writer of
// the framed copies, and the zip's deflated text entries: `bun run bench mutate bench/mutations/export-images.ts`.
// Each must turn its check red.
import type { Mutation } from "../mutation.ts";

export const mutations: readonly Mutation[] = [
  {
    name: "a deflated entry recorded as stored",
    file: "src/export/zip.ts",
    from: "method: smaller ? DEFLATED : STORED,",
    to: "method: STORED,",
    checks: ["unit:src/export/zip.test.ts"],
  },
  {
    name: "an entry deflate makes heavier deflated all the same",
    file: "src/export/zip.ts",
    from: "const smaller = compressed.length < data.length;",
    to: "const smaller = deflate;",
    checks: ["unit:src/export/zip.test.ts"],
  },
  {
    name: "an entry's size recorded as its deflated size",
    file: "src/export/zip.ts",
    from: "view.setUint32(at + 18, entry.size, true);",
    to: "view.setUint32(at + 18, entry.data.length, true);",
    checks: ["unit:src/export/zip.test.ts"],
  },
  {
    name: "steps.html stored, not deflated",
    file: "src/export/export.ts",
    from: '{ name: "steps.html", data: reportOf(session, shots, json), deflate: true },',
    to: '{ name: "steps.html", data: reportOf(session, shots, json) },',
    checks: ["e2e:highlight"],
  },
  {
    name: "with the framed image only, steps.html embeds the screenshot as taken",
    file: "src/export/export.ts",
    from: "const only: Shot = { entry: { name, data: bytes }, dataUrl: () => dataUrlOf(type, bytes) };",
    to: "const only: Shot = { entry: { name, data: bytes }, dataUrl: () => dataUrl };",
    checks: ["e2e:highlight"],
  },
  {
    name: "no ring drawn on the framed copy",
    file: "src/screenshots/canvas.ts",
    from: "    if (showsRing(highlight)) {",
    to: "    if (showsRing(null)) {",
    checks: ["e2e:highlight"],
  },
  {
    name: "a PNG row always filtered by none",
    file: "src/screenshots/png.ts",
    from: "    const filter = bestFilter(row, above, channels);",
    to: "    const filter = 0;",
    checks: ["unit:src/screenshots/png.test.ts"],
  },
  {
    name: "a PNG chunk's CRC taken over its data only",
    file: "src/screenshots/png.ts",
    from: "view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));",
    to: "view.setUint32(8 + data.length, crc32(out.subarray(8, 8 + data.length)));",
    checks: ["unit:src/screenshots/png.test.ts"],
  },
  {
    name: "an opaque image written with its alpha channel",
    file: "src/screenshots/png.ts",
    from: "  const opaque = isOpaque(rgba);",
    to: "  const opaque = false;",
    checks: ["unit:src/screenshots/png.test.ts"],
  },
];
