import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { DARK, FONT_FILES, LIGHT, PAGE, type Scheme } from "./palette.ts";
import { themeSheet } from "./sheet.ts";

/** WCAG's relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
    const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.039_28 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [light, dark] = [luminance(one), luminance(other)].toSorted((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const TEXT = [
  "ink",
  "muted",
  "accentText",
  "recording",
  "ok",
  "warn",
  "bad",
  "navigate",
  "click",
  "fill",
  "select",
  "check",
  "submit",
  "expect",
] as const satisfies readonly (keyof Scheme)[];

const SRC = join(import.meta.dir, "..");

/** Every file under `src/` with one of `extensions`, as its path from `src/`. */
function sources(extensions: readonly string[]): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((file) =>
    extensions.some((extension) => file.endsWith(extension)),
  );
}

describe("the palette", () => {
  for (const [name, scheme] of [
    ["light", LIGHT],
    ["dark", DARK],
  ] as const) {
    test(`${name}: every colour used as text reads at 4.5:1 on the page and on a panel`, () => {
      const low = TEXT.flatMap((token) =>
        [scheme.paper, scheme.surface, scheme.soft]
          .map((ground) => ({ token, ground, ratio: contrast(scheme[token], ground) }))
          .filter(({ ratio }) => ratio < 4.5),
      );
      expect(low).toEqual([]);
      expect(contrast(scheme.accentInk, scheme.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scheme.ink, scheme.expectFill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scheme.accentText, scheme.expectFill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scheme.accentText, scheme.accentSoft)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(PAGE.annotationText, PAGE.annotation)).toBeGreaterThanOrEqual(4.5);
    });
  }

  test("the sheet names every token, light and dark, and each font file it ships", () => {
    const sheet = themeSheet((file) => `fonts/${file}`);
    for (const token of Object.keys(LIGHT)) {
      const name = `--${token.replaceAll(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}:`;
      expect(sheet.split(name)).toHaveLength(3);
    }
    const shipped = readdirSync(join(import.meta.dir, "fonts")).filter((file) =>
      file.endsWith(".woff2"),
    );
    expect(FONT_FILES.map(({ file }): string => file).toSorted()).toEqual(shipped.toSorted());
  });

  test("no stylesheet or script outside src/theme/ writes a colour of its own", () => {
    // The grey covers drawn over masked values keep their own neutral grey (`screenshot-covers.md`).
    const own = sources([".css", ".ts", ".html"]).filter(
      (file) =>
        !file.startsWith("theme/") &&
        !file.endsWith(".test.ts") &&
        file !== join("screenshots", "canvas.ts"),
    );
    const found = own.flatMap((file) =>
      [...readFileSync(join(SRC, file), "utf8").matchAll(/#[\da-f]{3,8}\b(?![-\w])/giu)]
        .map((match) => `${file}: ${match[0]}`)
        .filter((hit) => !/#(?:step|shot)-/u.test(hit)),
    );
    expect(found).toEqual([]);
  });
});
