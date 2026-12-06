import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

const window = new Window();
let controls: typeof import("./controls.ts");

beforeAll(async () => {
  // controls.ts tests instances against the page's DOM classes, which happy-dom exposes only on its window.
  Object.assign(globalThis, {
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLInputElement: window.HTMLInputElement,
    HTMLSelectElement: window.HTMLSelectElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    SVGElement: window.SVGElement,
    ShadowRoot: window.ShadowRoot,
  });
  controls = await import("./controls.ts");
});
afterAll(() => window.happyDOM.close());

const ICON = '<svg viewBox="0 0 10 10"><g><path d="M0 0h10v10z"></path></g></svg>';

function clicked(html: string, selector: string, root: ParentNode = document.body): Element {
  if (root === document.body) {
    document.body.innerHTML = html;
  }
  const found = root.querySelector(selector);
  if (found === null) {
    throw new Error(`No ${selector}`);
  }
  return controls.clickTargetOf(found);
}

describe("clickTargetOf", () => {
  test("a click inside a control acts on the control, inside a drawing too", () => {
    expect(clicked('<button id="b"><span>Ok</span></button>', "span").id).toBe("b");
    expect(clicked(`<a href="/x" id="a">${ICON}</a>`, "path").id).toBe("a");
  });

  test("a click on an icon's path, with no control around it, acts on the element around the drawing", () => {
    const target = clicked(`<span id="edit-record-2" title="Edit">${ICON}</span>`, "path");
    expect(target.id).toBe("edit-record-2");
    expect(clicked(`<div id="d">${ICON}</div>`, "svg").id).toBe("d");
  });

  test("a part of a large drawing, a chart's bar or a map's region, stays the target", () => {
    document.body.innerHTML =
      '<div id="chart"><svg width="400" height="300"><rect class="bar"></rect><rect class="bar"></rect></svg></div>';
    const svg = document.querySelector("svg");
    if (svg === null) {
      throw new Error("No svg");
    }
    // happy-dom lays nothing out: the chart's size is the page's.
    svg.getBoundingClientRect = () => {
      const [x, y, width, height] = [0, 0, 400, 300];
      const box = { x, y, width, height, left: x, top: y, right: width, bottom: height };
      return { ...box, toJSON: () => box };
    };
    const bar = document.querySelectorAll("rect")[1];
    if (bar === undefined) {
      throw new Error("No bar");
    }
    expect(controls.clickTargetOf(bar)).toBe(bar);
  });

  test("an icon beside other content, a chip's ×, stays the target", () => {
    expect(clicked(`<span class="chip">Lausanne ${ICON}</span>`, "path").localName).toBe("path");
    expect(clicked(`<span class="chip"><b>Lausanne</b>${ICON}</span>`, "path").localName).toBe(
      "path",
    );
  });

  test("an icon its container holds with blank text and a comment around is still its whole content", () => {
    expect(clicked(`<span id="s">\n  <!-- icône -->${ICON}\n</span>`, "path").id).toBe("s");
  });

  test("a part of a drawing the page names stays the target", () => {
    expect(clicked('<div><svg><rect id="bar-2024"></rect></svg></div>', "rect").id).toBe(
      "bar-2024",
    );
    expect(
      clicked('<div><svg aria-label="Ventes"><rect class="bar"></rect></svg></div>', "rect")
        .localName,
    ).toBe("rect");
  });

  test("a drawing at the top of a shadow root acts on its host", () => {
    document.body.innerHTML = '<icon-button id="host"></icon-button>';
    const root = document.querySelector("#host")?.attachShadow({ mode: "open" });
    if (root === undefined) {
      throw new Error("No host");
    }
    root.innerHTML = ICON;
    expect(clicked("", "path", root).id).toBe("host");
  });

  test("an HTML element with no control around it stays the target", () => {
    expect(clicked('<div id="x"><span id="y">a</span></div>', "#y").id).toBe("y");
  });
});
