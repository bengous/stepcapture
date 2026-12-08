import { describe, expect, test } from "bun:test";

import { looseKey, loosened, folded, rangesOf } from "../mask/fold.ts";
import { BETWEEN_NODES, soughtOf } from "./repeats.ts";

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

describe("the text searched", () => {
  // The parts found are placed in the node they start in: none may cross into the next one.
  test("keeps the mark between two nodes, which no value is found across", () => {
    const text = `Jean \u00A0${BETWEEN_NODES}  Dupont\u200B${BETWEEN_NODES}\u0301Muller`;
    for (const fold of [folded(text), loosened(text)]) {
      expect(fold.text.split(BETWEEN_NODES)).toHaveLength(3);
    }
    expect(rangesOf(loosened(text), [looseKey("Jean Dupont"), looseKey("Dupont Muller")])).toEqual(
      [],
    );
    expect(soughtOf(new Map([[`Jean${BETWEEN_NODES}Dupont`, false]]), new Map())).toEqual({
      exact: { plain: [], secret: [] },
      loose: { plain: [], secret: [] },
    });
  });
});
