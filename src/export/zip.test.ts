import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readZip } from "../../scripts/read-zip.ts";
import { crc32, zipParts } from "./zip.ts";
import type { ZipEntry } from "./zip.ts";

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

const archive = async (entries: readonly ZipEntry[] = ENTRIES): Promise<Uint8Array> =>
  Buffer.concat(await zipParts(entries, MODIFIED));

/** Runs a tool on a zip of `entries` written to disk, and gives its exit code and output. */
async function withTool(
  command: (file: string) => string[],
  entries: readonly ZipEntry[] = ENTRIES,
): Promise<{ code: number; out: string }> {
  const folder = await mkdtemp(join(tmpdir(), "stepcapture-zip-"));
  try {
    const file = join(folder, "export.zip");
    await Bun.write(file, await archive(entries));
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
  test("reads back entry by entry, in order, with each CRC checked", async () => {
    const read = readZip(await archive());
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

  test("an empty archive is still a zip", async () => {
    expect(readZip(Buffer.concat(await zipParts([], MODIFIED))).size).toBe(0);
  });
});

describe("zipParts with deflated entries", () => {
  // A report holds its screenshots in base64: text that deflate brings back to about the bytes' weight.
  const report = encoder.encode(
    `<img src="data:image/png;base64,${Buffer.from(ENTRIES[2]?.data ?? []).toString("base64")}">`,
  );
  const markdown = encoder.encode(
    `# Scenario: Créer un employé\n${"- click: button Ajouter\n".repeat(40)}`,
  );
  let seed = 7;
  const noise = Uint8Array.from({ length: 4096 }, () => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return seed >>> 24;
  });
  const DEFLATED: ZipEntry[] = [
    { name: "steps.html", data: report, deflate: true },
    { name: "steps.md", data: markdown, deflate: true },
    { name: "bruit.bin", data: noise, deflate: true },
    { name: "step-01.png", data: ENTRIES[2]?.data ?? new Uint8Array(0) },
  ];

  test("reads back the same bytes, the archive lighter than with every entry stored", async () => {
    const zip = await archive(DEFLATED);
    const read = readZip(zip);
    for (const { name, data } of DEFLATED) {
      expect(read.get(name)).toEqual(data);
    }
    const stored = await archive(DEFLATED.map(({ name, data }) => ({ name, data })));
    expect(zip.length).toBeLessThan(stored.length - report.length / 2);
  });

  test("deflates what deflate makes smaller, stores the rest, as Python's zipfile reads them", async () => {
    const script = [
      "import sys, zipfile",
      "z = zipfile.ZipFile(sys.argv[1])",
      "assert z.testzip() is None",
      "for i in z.infolist(): print(i.filename, i.file_size, i.compress_type)",
    ].join("\n");
    const { code, out } = await withTool((file) => ["python3", "-I", "-c", script, file], DEFLATED);
    expect(code).toBe(0);
    expect(out.trim().split("\n")).toEqual([
      `steps.html ${String(report.length)} 8`,
      `steps.md ${String(markdown.length)} 8`,
      `bruit.bin ${String(noise.length)} 0`,
      `step-01.png ${String(ENTRIES[2]?.data.length)} 0`,
    ]);
  });

  test("passes unzip's integrity test and extracts in bsdtar", async () => {
    const unzip = await withTool((file) => ["unzip", "-t", file], DEFLATED);
    expect(unzip.out).toContain("No errors detected");
    expect(unzip.code).toBe(0);
    const tar = await withTool((file) => ["bsdtar", "-xOf", file, "steps.md"], DEFLATED);
    expect(tar.code).toBe(0);
    expect(tar.out).toBe(new TextDecoder().decode(markdown));
  });
});
