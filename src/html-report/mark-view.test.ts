import { describe, expect, test } from "bun:test";

import type { Areas } from "./hidden.ts";
import { html, htmlText } from "./html.ts";
import { wrapped } from "./mark-shapes.ts";
import { marksLayer, markTools } from "./mark-view.ts";
import type { Marks } from "./marks.ts";

const SIZE = { width: 1280, height: 800 };
const flat = (markup: string): string => markup.replaceAll(/\s+/gu, " ");
const MARKS: Marks = {
  ...SIZE,
  items: [
    { kind: "arrow", x1: 10, y1: 20, x2: 300, y2: 200 },
    { kind: "label", x: 400, y: 300, text: "<b>Prix</b>" },
  ],
};
const AREAS: Areas = {
  ...SIZE,
  items: [{ kind: "hide", x: 0, y: 700, w: 640, h: 100, at: 3 }],
  on: 4,
};

describe("marksLayer", () => {
  const layer = flat(htmlText(marksLayer({ marks: MARKS, areas: AREAS }) ?? html``));

  test("draws in the image's pixels, so that it follows the image at any size", () => {
    expect(layer).toStartWith(
      '<svg class="marks" viewBox="0 0 1280 800" preserveAspectRatio="none"',
    );
  });

  test("draws the areas hidden on the image under the step's own marks", () => {
    expect(layer).toContain('<rect class="mark-area" x="0" y="700" width="640" height="100"');
    expect(layer.indexOf("mark-area")).toBeLessThan(layer.indexOf('class="mark-shape'));
  });

  test("writes a text as text, never as markup", () => {
    expect(layer).toContain(">&lt;b&gt;Prix&lt;/b&gt;</tspan");
  });

  test("draws nothing over a screenshot with no mark", () => {
    expect(marksLayer({ marks: undefined, areas: undefined })).toBeNull();
  });
});

describe("markTools", () => {
  test("lists a step's marks and the areas hidden on its image, each with the button that takes it away", () => {
    const tools = flat(htmlText(markTools({ marks: MARKS, areas: AREAS }, true)));
    expect(tools.match(/data-action="unmark"/gu)).toHaveLength(2);
    expect(tools).toContain('data-action="unhide" data-index="3"');
    expect(tools).toContain("Zone masquée · 4 étapes");
    expect(tools).toContain(
      'data-field="label" data-mark="1" maxlength="200" value="&lt;b&gt;Prix&lt;/b&gt;"',
    );
  });

  test("offers to hide an area only in an image inside the page", () => {
    const none = { marks: undefined, areas: undefined };
    expect(htmlText(markTools(none, true))).toContain('data-tool="hide"');
    expect(htmlText(markTools(none, false))).not.toContain('data-tool="hide"');
    expect(htmlText(markTools(none, false))).toContain("Masquer n&#39;est pas proposé");
  });
});

describe("wrapped", () => {
  test("cuts a text between words, in lines of at most so many letters", () => {
    expect(wrapped("Le prix doit rester 29.99", 10)).toEqual([
      "Le prix",
      "doit",
      "rester",
      "29.99",
    ]);
    expect(wrapped("  un   deux  ", 10)).toEqual(["un deux"]);
  });

  test("cuts inside a word longer than a line", () => {
    expect(wrapped("abcdefghijkl mn", 5)).toEqual(["abcde", "fghij", "kl mn"]);
  });
});
