import { describe, expect, test } from "bun:test";

import { html, htmlText } from "./html.ts";
import { marksLayer, markTools } from "./mark-view.ts";
import type { Marks } from "./marks.ts";

const SIZE = { width: 1280, height: 800 };
const flat = (markup: string): string => markup.replaceAll(/\s+/gu, " ");
const MARKS: Marks = {
  ...SIZE,
  items: [
    { kind: "arrow", x1: 10, y1: 20, x2: 300, y2: 200 },
    { kind: "hide", x: 0, y: 0, w: 1280, h: 40 },
    { kind: "label", x: 400, y: 300, text: "<b>Prix</b>" },
  ],
};
const TWIN: Marks = { ...SIZE, items: [{ kind: "hide", x: 0, y: 700, w: 640, h: 100 }] };

describe("marksLayer", () => {
  const layer = flat(htmlText(marksLayer({ marks: MARKS, areas: TWIN }) ?? html``));

  test("draws in the image's pixels, so that it follows the image at any size", () => {
    expect(layer).toStartWith(
      '<svg class="marks" viewBox="0 0 1280 800" preserveAspectRatio="none"',
    );
  });

  test("draws the areas hidden on any step with the same image, under the step's own marks", () => {
    expect(layer).toContain('<rect class="mark-area" x="0" y="700" width="640" height="100"');
    expect(layer).not.toContain('y="0" width="1280" height="40"');
    expect(layer.indexOf("mark-area")).toBeLessThan(layer.indexOf('class="mark-shape"'));
  });

  test("writes a text as text, never as markup", () => {
    expect(layer).toContain("&lt;b&gt;Prix&lt;/b&gt;</text>");
  });

  test("draws nothing over a screenshot with no mark", () => {
    expect(marksLayer({ marks: undefined, areas: undefined })).toBeNull();
  });
});

describe("markTools", () => {
  test("lists a step's marks, each with the button that takes it away, and a text as a field", () => {
    const tools = flat(htmlText(markTools(MARKS, true)));
    expect(tools.match(/data-action="unmark"/gu)).toHaveLength(3);
    expect(tools).toContain(
      'data-field="label" data-mark="2" maxlength="200" value="&lt;b&gt;Prix&lt;/b&gt;"',
    );
  });

  test("offers to hide an area only in an image inside the page", () => {
    expect(htmlText(markTools(undefined, true))).toContain('data-tool="hide"');
    expect(htmlText(markTools(undefined, false))).not.toContain('data-tool="hide"');
  });
});
