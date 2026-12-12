import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { refusal, verdictOf } from "./mutation.ts";
import type { Mutation } from "./mutation.ts";

const CHECKOUT = join(import.meta.dir, "..");
const RECIPES = join(import.meta.dir, "mutations");

const recipes = await Promise.all(
  readdirSync(RECIPES)
    .filter((name) => name.endsWith(".ts"))
    .map(async (file) => {
      const { mutations } = (await import(join(RECIPES, file))) as { mutations: Mutation[] };
      return { file, mutations };
    }),
);

describe("every mutation of bench/mutations still applies to the code", () => {
  for (const { file, mutations } of recipes) {
    test(`${file} lists mutations`, () => {
      expect(mutations.length).toBeGreaterThan(0);
    });
    for (const mutation of mutations) {
      test(`${file}: ${mutation.name}`, async () => {
        expect(await refusal(mutation, CHECKOUT)).toBe("");
        expect(mutation.checks.length).toBeGreaterThan(0);
      });
    }
  }
});

/** Why a mutation of `from` is refused in a tree holding only `f.ts`, written `source`. */
async function refusalIn(source: string, from: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "mutation-test-"));
  try {
    await writeFile(join(root, "f.ts"), source);
    return await refusal({ name: "n", file: "f.ts", from, to: "x", checks: ["unit:x"] }, root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("a mutation is refused when its text does not occur exactly once", () => {
  test("once: applies", async () => {
    expect(await refusalIn("a = 1;\nb = 2;\n", "a = 1;")).toBe("");
  });
  test("never: the code moved on", async () => {
    expect(await refusalIn("a = 1;\n", "c = 3;")).toContain("occurs 0 times");
  });
  test("twice: which one is meant is unknown", async () => {
    expect(await refusalIn("a = 1;\na = 1;\n", "a = 1;")).toContain("occurs 2 times");
  });
  test("a file that is gone", async () => {
    const root = await mkdtemp(join(tmpdir(), "mutation-test-"));
    try {
      expect(
        await refusal({ name: "n", file: "gone.ts", from: "a", to: "b", checks: ["unit:x"] }, root),
      ).toBe("no file gone.ts");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("only a check green before the mutation and red after it shows a protection", () => {
  const none = new Set<string>();
  test("a check turned red", () => {
    expect(
      verdictOf(
        true,
        [
          ["unit:a", false],
          ["unit:b", true],
        ],
        none,
      ),
    ).toBe("RED");
  });
  test("every check stayed green: nothing tests the protection", () => {
    expect(verdictOf(true, [["unit:a", false]], none)).toBe("GREEN");
  });
  test("a mutant that does not build shows nothing", () => {
    expect(verdictOf(false, [], none)).toBe("UNBUILT");
  });
  test("a check red before the mutation too shows nothing", () => {
    expect(verdictOf(true, [["unit:a", true]], new Set(["unit:a"]))).toBe("NO WITNESS");
  });
  test("another check, green before, still can", () => {
    const before = new Set(["unit:a"]);
    expect(
      verdictOf(
        true,
        [
          ["unit:a", true],
          ["unit:b", true],
        ],
        before,
      ),
    ).toBe("RED");
    expect(
      verdictOf(
        true,
        [
          ["unit:a", true],
          ["unit:b", false],
        ],
        before,
      ),
    ).toBe("GREEN");
  });
});
