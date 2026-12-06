import { describe, expect, test } from "bun:test";

import { soughtOf } from "./repeats.ts";

describe("soughtOf", () => {
  test("seeks a field's value folded as the page's text is, from four characters once folded", () => {
    expect(
      soughtOf(
        new Map([
          ["Café-Crème", false],
          ["ééé", false],
          ["ｃｏｄｅ", true],
        ]),
        new Map([["Titre  Été", false]]),
      ),
    ).toEqual({
      exact: { plain: ["Cafe-Creme"], secret: ["code"] },
      loose: { plain: ["titre ete"], secret: [] },
    });
  });
});
