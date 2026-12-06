import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readZip } from "../../scripts/read-zip.ts";
import { crc32, zipParts } from "./zip.ts";

const encoder = new TextEncoder();
const ENTRIES = [
  { name: "steps.md", data: encoder.encode("# Scenario: Créer un employé\n") },
  { name: "steps.json", data: encoder.encode('{"name":"Créer un employé"}') },
  {
    name: "step-01.png",
    data: Uint8Array.from({ length: 70_000 }, (_, index) => (index * 31) % 251),
  },
  { name: "vide.txt", data: new Uint8Array(0) },
];
const MODIFIED = new Date(2026, 11, 4, 9, 26, 53);

const archive = (): Uint8Array => Buffer.concat(zipParts(ENTRIES, MODIFIED));

/** Runs a tool on a zip written to disk, and gives its exit code and output. */
async function withTool(
  command: (file: string) => string[],
): Promise<{ code: number; out: string }> {
  const folder = await mkdtemp(join(tmpdir(), "stepcapture-zip-"));
  try {
    const file = join(folder, "export.zip");
    await Bun.write(file, archive());
    const run = Bun.spawnSync(command(file), { stdout: "pipe", stderr: "pipe" });
    return { code: run.exitCode, out: `${run.stdout.toString()}${run.stderr.toString()}` };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

describe("crc32", () => {
  test("gives the CRC-32 of gzip and PNG", () => {
    expect(crc32(encoder.encode("123456789"))).toBe(0xcb_f4_39_26);
    expect(crc32(new Uint8Array(0))).toBe(0);
    expect(crc32(ENTRIES[2]?.data ?? new Uint8Array(0))).toBe(
      Bun.hash.crc32(ENTRIES[2]?.data ?? new Uint8Array(0)),
    );
  });
});

describe("zipParts", () => {
  test("reads back entry by entry, in order, with each CRC checked", () => {
    const read = readZip(archive());
    expect([...read.keys()]).toEqual(ENTRIES.map(({ name }) => name));
    for (const { name, data } of ENTRIES) {
      expect(read.get(name)).toEqual(data);
    }
  });

  test("passes unzip's integrity test", async () => {
    const { code, out } = await withTool((file) => ["unzip", "-t", file]);
    expect(out).toContain("No errors detected");
    expect(code).toBe(0);
  });

  test("opens in Python's zipfile with UTF-8 names, contents and dates", async () => {
    const script = [
      "import sys, zipfile",
      "z = zipfile.ZipFile(sys.argv[1])",
      "assert z.testzip() is None",
      "for i in z.infolist(): print(i.filename, i.file_size, i.compress_type, i.date_time, i.flag_bits & 0x800)",
      "print(z.read('steps.md').decode('utf-8'), end='')",
    ].join("\n");
    const { code, out } = await withTool((file) => ["python3", "-I", "-c", script, file]);
    expect(code).toBe(0);
    expect(out).toBe(
      [
        ...ENTRIES.map(
          ({ name, data }) => `${name} ${String(data.length)} 0 (2026, 12, 4, 9, 26, 52) 2048`,
        ),
        "# Scenario: Créer un employé\n",
      ].join("\n"),
    );
  });

  test("lists in bsdtar, the libarchive tool behind Windows' tar", async () => {
    const { code, out } = await withTool((file) => ["bsdtar", "-tf", file]);
    expect(code).toBe(0);
    expect(out.trim().split("\n")).toEqual(ENTRIES.map(({ name }) => name));
  });

  test("an empty archive is still a zip", () => {
    expect(readZip(Buffer.concat(zipParts([], MODIFIED))).size).toBe(0);
  });
});
