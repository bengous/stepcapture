import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

import { looseKey, loosened, folded, rangesOf } from "../mask/fold.ts";
import type { Place, Sought } from "./repeats.ts";
import { BETWEEN_NODES, keepValues, repeatsIn, soughtOf, valueOfField } from "./repeats.ts";

const window = new Window();

beforeAll(() => {
  // The search tells nodes apart against the page's DOM classes, which happy-dom exposes only on its window.
  Object.assign(globalThis, { Node: window.Node, Element: window.Element });
  // happy-dom lays nothing out: a range's box is drawn from its offsets, ten pixels a character, on the line its
  // element's `data-line` names.
  Reflect.set(window.Range.prototype, "getClientRects", function (this: Range) {
    const line = Number(this.startContainer.parentElement?.dataset["line"] ?? 0);
    return [
      new window.DOMRect(
        this.startOffset * 10,
        line * 20,
        (this.endOffset - this.startOffset) * 10,
        20,
      ),
    ];
  });
});
afterAll(() => window.happyDOM.close());

function body(html: string): void {
  window.document.body.innerHTML = html;
}

function element(selector: string): Element {
  const one = window.document.querySelector(selector);
  if (one === null) {
    throw new Error(`No ${selector}`);
  }
  return one as unknown as Element;
}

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

describe("keepValues", () => {
  test("keeps each line a field holds, trimmed, without the fillers an editor draws nothing for", () => {
    body(
      `<textarea id="notes"></textarea><div id="editor" contenteditable="true">Rue <b>du\u200B Lac 12</b></div>`,
    );
    const notes = element("#notes");
    Reflect.set(notes, "value", "  Jean Dupont \nab\n\u2060Lausanne");
    const values = new Map<string, boolean>();
    keepValues(notes, false, values);
    keepValues(element("#editor"), false, values);
    expect([...values.keys()]).toEqual(
      ["Jean Dupont", "Lausanne", "Rue", "du Lac 12"].filter((one) => one.length >= 4),
    );
  });

  test("keeps a value from four characters to five hundred, and two hundred values at most", () => {
    body(`<textarea id="field"></textarea>`);
    const field = element("#field");
    const values = new Map<string, boolean>();
    for (const value of ["abc", "abcd", "x".repeat(500), "y".repeat(501)]) {
      Reflect.set(field, "value", value);
      keepValues(field, false, values);
    }
    expect([...values.keys()]).toEqual(["abcd", "x".repeat(500)]);
    Reflect.set(
      field,
      "value",
      Array.from({ length: 300 }, (_, index) => `value ${String(index)}`).join("\n"),
    );
    keepValues(field, false, values);
    expect(values.size).toBe(200);
  });

  test("a value once held by a password stays a password's", () => {
    body(`<input id="field">`);
    const field = element("#field");
    Reflect.set(field, "value", "Sésame 2026");
    const values = new Map<string, boolean>();
    keepValues(field, true, values);
    keepValues(field, false, values);
    expect(values.get("Sésame 2026")).toBe(true);
    const plain = new Map<string, boolean>();
    keepValues(field, false, plain);
    expect(plain.get("Sésame 2026")).toBe(false);
  });

  test("keeps nothing of an element that is no field", () => {
    body(`<div id="text">Jean Dupont</div>`);
    const values = new Map<string, boolean>();
    keepValues(element("#text"), false, values);
    expect(values.size).toBe(0);
    expect(valueOfField(element("#text"))).toBe("");
  });
});

const CLIP = { left: 0, top: 0, width: 1000, height: 1000 };
const ORIGIN = { x: 0, y: 0 };
// No box around the text clips it: what a box cuts is `visiblePart`'s, checked in `visible.test.ts`.
const UNCLIPPED = {
  getComputedStyle: () => ({
    display: "block",
    overflowX: "visible",
    overflowY: "visible",
    position: "static",
    transform: "none",
  }),
} as unknown as globalThis.Window;

/** The document's body, read as a place whose text is searched. */
function place(offset = ORIGIN, clip = CLIP): Place {
  return {
    elements: Array.from(window.document.body.querySelectorAll("*")) as unknown as Element[],
    view: UNCLIPPED,
    offset,
    clip,
  };
}

/** What `repeatsIn` finds, in reading order: the order found is not the page's. */
function found(where: Place, values: Sought): ReturnType<typeof repeatsIn> {
  return repeatsIn(where, values).toSorted(
    (one, other) => one.top - other.top || one.left - other.left,
  );
}

function sought(exact: Record<string, boolean>, loose: Record<string, boolean> = {}): Sought {
  return soughtOf(new Map(Object.entries(exact)), new Map(Object.entries(loose)));
}

describe("repeatsIn", () => {
  test("finds a value in the node it shows in, among many, placed in the report's viewport", () => {
    body(
      ["Bonjour", "Madame", "Jean Dupont,", "votre", "commande", "pour Jean Dupont"]
        .map((text, line) => `<p data-line="${String(line)}">${text}</p>`)
        .join(""),
    );
    expect(
      found(place({ x: 5, y: 1000 }, { ...CLIP, height: 2000 }), sought({ "Jean Dupont": false })),
    ).toEqual([
      { left: 5, top: 1040, width: 110, height: 20, secret: false },
      { left: 55, top: 1100, width: 110, height: 20, secret: false },
    ]);
  });

  test("says which value found is a password's", () => {
    body(`<p data-line="1">Code Sésame 2026 et Jean Dupont</p>`);
    expect(found(place(), sought({ "Sésame 2026": true, "Jean Dupont": false }))).toEqual([
      { left: 50, top: 20, width: 110, height: 20, secret: true },
      { left: 200, top: 20, width: 110, height: 20, secret: false },
    ]);
  });

  test("seeks a field's value as cased, a remembered one whatever its case", () => {
    body(`<p data-line="0">JEAN DUPONT</p><p data-line="1">Lausanne</p>`);
    expect(found(place(), sought({ "Jean Dupont": false }))).toEqual([]);
    expect(found(place(), sought({}, { "jean dupont": true, LAUSANNE: false }))).toEqual([
      { left: 0, top: 0, width: 110, height: 20, secret: true },
      { left: 0, top: 20, width: 80, height: 20, secret: false },
    ]);
  });

  test("leaves the text a field covers, the text no one sees, and what the clip cuts away", () => {
    body(
      `<textarea data-line="0">Jean Dupont</textarea>` +
        `<div contenteditable="true"><b data-line="1">Jean Dupont</b></div>` +
        `<p data-line="2" style="display: none">Jean Dupont</p>` +
        `<p data-line="4" style="visibility: hidden">Jean Dupont</p>` +
        `<p data-line="3"><script>"Jean Dupont"</script></p>` +
        `<p data-line="40">Jean Dupont</p>`,
    );
    expect(
      found(place(ORIGIN, { ...CLIP, height: 500 }), sought({ "Jean Dupont": false })),
    ).toEqual([]);
  });

  test("seeks the values of fields and the remembered ones together, passwords or not", () => {
    body(`<p data-line="0">Jean Dupont</p><p data-line="1">Lausanne</p>`);
    for (const secret of [false, true]) {
      expect(found(place(), sought({ "Jean Dupont": secret }, { lausanne: secret }))).toEqual([
        { left: 0, top: 0, width: 110, height: 20, secret },
        { left: 0, top: 20, width: 80, height: 20, secret },
      ]);
    }
  });

  test("seeks nothing when no value is sought", () => {
    body(`<p data-line="0">Jean Dupont</p>`);
    expect(found(place(), sought({}))).toEqual([]);
  });
});
