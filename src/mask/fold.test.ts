import { describe, expect, test } from "bun:test";

import { exactKey, folded, loosened, looseKey, rangesOf } from "./fold.ts";

describe("folded", () => {
  test("is the text itself, with no map, for ASCII", () => {
    expect(folded("Plain text 42")).toEqual({ text: "Plain text 42", starts: null, ends: null });
  });

  test("drops accents, invisible characters and compatibility forms, and maps back to the text", () => {
    const fold = folded("Ca​fé ﬁ Ｘ");
    expect(fold.text).toBe("Cafe fi X");
    // `e` and its combining accent are one character of the fold; the zero-width space goes with `a`.
    expect([fold.starts?.[3], fold.ends?.[3], fold.ends?.[1]]).toEqual([4, 6, 3]);
    // Both letters of the ligature come from it whole.
    expect([fold.starts?.[5], fold.ends?.[5], fold.starts?.[6], fold.ends?.[6]]).toEqual([
      7, 8, 7, 8,
    ]);
  });
});

describe("loosened", () => {
  test("makes each run of spaces one and lowers the case, keeping the way back", () => {
    const text = "Jean \n\t DUPONT ΟΔΟΣ";
    const loose = loosened(text);
    expect(loose.text).toBe("jean dupont οδοσ");
    expect([loose.starts?.[4], loose.ends?.[4]]).toEqual([4, 8]);
    expect(loosened("plain words").starts).toBeNull();
  });
});

describe("rangesOf", () => {
  test("a value found is a range of the text as written, the marks after it included", () => {
    const text = "Voir CAFÉ́  et ﬁn, café";
    const ranges = rangesOf(loosened(text), [looseKey("Café")]);
    expect(ranges.map(([start, end]) => text.slice(start, end))).toEqual(["CAFÉ́", "café"]);
  });

  test("values that overlap, or share a character, make one range", () => {
    expect(rangesOf(loosened("abcdef"), ["abcd", "cdef"])).toEqual([[0, 6]]);
    expect(rangesOf(folded("ﬁ"), ["f", "i"])).toEqual([[0, 1]]);
  });

  test("a value of thousands of words is a string, not a pattern: Chromium refuses such a pattern", () => {
    const words = Array.from({ length: 6000 }, (_, index) => `mot${String(index)}`).join(" ");
    expect(rangesOf(loosened(`avant ${words} après`), [looseKey(words)])).toEqual([
      [6, 6 + words.length],
    ]);
  });

  test("a value's keys are folded as the text is", () => {
    expect(exactKey("Ｃafé.")).toBe("Cafe.");
    expect(looseKey("  Jean  Dupont-é ")).toBe("jean dupont-e");
  });
});

describe("a run of marks", () => {
  test("two marks typed out of their canonical order compare equal to the order a page normalises them to", () => {
    const typed = String.fromCodePoint(0x0e_1b, 0x0e_48, 0x0e_38);
    expect(loosened(typed).text).toBe(loosened(typed.normalize("NFC")).text);
  });

  test("a page of thousands of stacked marks is folded at once, without throwing", () => {
    const zalgo = `a${"\u0E48\u0E38".repeat(100_000)}b`;
    const started = performance.now();
    expect(loosened(zalgo).text.length).toBe(zalgo.length);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
