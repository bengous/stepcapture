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

// happy-dom lays nothing out: each test gives the boxes the page would.
/** A box as `place` takes it: left, top, width, height. */
type Box = readonly [number, number, number, number];

function place(element: Element | null, x: number, y: number, width: number, height: number): void {
  if (element === null) {
    throw new Error("Nothing to place");
  }
  element.getBoundingClientRect = () => {
    const box = { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height };
    return { ...box, toJSON: () => box } as DOMRect;
  };
}

/** Five stars of a 60 × 12 rating in `#rating`, 12 px apart, the container laid out around the drawing. */
function rating(tag: string): Element[] {
  const parts = [0, 12, 24, 36, 48].map((x) => `<${tag} data-x="${String(x)}"></${tag}>`).join("");
  document.body.innerHTML = `<span id="rating"><svg width="60" height="12">${parts}</svg></span>`;
  place(document.querySelector("#rating"), 0, 0, 60, 16);
  place(document.querySelector("svg"), 0, 2, 60, 12);
  const stars = [...document.querySelectorAll(tag)];
  stars.forEach((star, rank) => {
    place(star, rank * 12, 2, 10, 12);
  });
  return stars;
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

  test("a star of a small rating, or a bar of a sparkline, stays the target unless the centre is on it", () => {
    for (const tag of ["path", "rect"]) {
      const stars = rating(tag);
      const fourth = stars[3];
      const third = stars[2];
      if (fourth === undefined || third === undefined) {
        throw new Error("No stars");
      }
      expect(controls.clickTargetOf(fourth)).toBe(fourth);
      // A click at the rating's centre lands on the third star: the rating is what a replay reaches.
      expect(controls.clickTargetOf(third).id).toBe("rating");
    }
  });

  test("an icon alone in a wider element, a table cell, stays the target", () => {
    document.body.innerHTML = `<table><tr><td>Ligne A</td><td id="cell">${ICON}</td></tr></table>`;
    place(document.querySelector("#cell"), 100, 0, 300, 30);
    place(document.querySelector("svg"), 100, 5, 20, 20);
    place(document.querySelector("path"), 100, 5, 20, 20);
    const path = document.querySelector("path");
    expect(path === null ? null : controls.clickTargetOf(path)).toBe(path);
    // Centred in its cell, the icon is what a click at the cell's centre reaches.
    place(document.querySelector("svg"), 240, 5, 20, 20);
    place(document.querySelector("path"), 240, 5, 20, 20);
    expect(path === null ? null : controls.clickTargetOf(path).id).toBe("cell");
  });

  test("a stroke of an icon drawn in several parts that meet acts on the element around it", () => {
    // A bin: its lid, a line along the top, is off the centre but meets the body.
    document.body.innerHTML =
      '<span id="bin" title="Supprimer"><svg width="24" height="24"><path></path><path></path><line></line></svg></span>';
    place(document.querySelector("#bin"), 0, 0, 24, 24);
    place(document.querySelector("svg"), 0, 0, 24, 24);
    const [lid, body] = [...document.querySelectorAll("path")];
    place(lid ?? null, 3, 6, 18, 0);
    place(body ?? null, 5, 6, 14, 16);
    place(document.querySelector("line"), 10, 11, 0, 6);
    expect(lid === undefined ? null : controls.clickTargetOf(lid).id).toBe("bin");
  });

  test("a part of a large drawing, a chart's bar or a map's region, stays the target", () => {
    document.body.innerHTML =
      '<div id="chart"><svg width="400" height="300"><rect class="bar"></rect><rect class="bar"></rect></svg></div>';
    place(document.querySelector("svg"), 0, 0, 400, 300);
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

  test("strokes of an icon that only touch, on any side, meet", () => {
    document.body.innerHTML =
      '<span id="icon"><svg width="24" height="24"><path data-part="a"></path><path data-part="b"></path></svg></span>';
    place(document.querySelector("#icon"), 0, 0, 24, 24);
    place(document.querySelector("svg"), 0, 0, 24, 24);
    const [a, b] = [
      document.querySelector("[data-part=a]"),
      document.querySelector("[data-part=b]"),
    ];
    // The stroke clicked, off the centre, touches the other at its right, its left, its top.
    const touching: ReadonlyArray<readonly [Box, Box]> = [
      [
        [0, 10, 4, 4],
        [4, 0, 20, 24],
      ],
      [
        [20, 10, 4, 4],
        [0, 0, 20, 24],
      ],
      [
        [10, 20, 4, 4],
        [0, 0, 24, 20],
      ],
    ];
    for (const [stroke, other] of touching) {
      place(a, ...stroke);
      place(b, ...other);
      expect(a === null ? null : controls.clickTargetOf(a).id).toBe("icon");
    }
  });

  test("a thin line meets the stroke it crosses; an empty part or a definition meets nothing", () => {
    document.body.innerHTML =
      '<span id="icon"><svg width="24" height="24"><defs><path data-part="def"></path></defs><path data-part="a"></path><line></line><path data-part="far"></path><path data-part="empty"></path></svg></span>';
    place(document.querySelector("#icon"), 0, 0, 24, 24);
    place(document.querySelector("svg"), 0, 0, 24, 24);
    const a = document.querySelector("[data-part=a]");
    place(a, 0, 10, 4, 4);
    place(document.querySelector("[data-part=far]"), 20, 0, 4, 4);
    place(document.querySelector("line"), 2, 0, 0, 24);
    place(document.querySelector("[data-part=def]"), 0, 0, 24, 24);
    place(document.querySelector("[data-part=empty]"), 18, 0, 0, 0);
    expect(a === null ? null : controls.clickTargetOf(a).id).toBe("icon");
    // Without the line, the stroke clicked stands apart from the far one: the empty part and the definition, which
    // touch it, paint nothing there.
    document.querySelector("line")?.remove();
    place(document.querySelector("[data-part=empty]"), 4, 10, 0, 0);
    expect(a === null ? null : controls.clickTargetOf(a)).toBe(a);
  });

  test("an icon drawn in one part acts on the element around it, wherever the click landed", () => {
    document.body.innerHTML =
      '<span id="icon"><svg width="24" height="24"><path></path></svg></span>';
    place(document.querySelector("#icon"), 0, 0, 24, 24);
    place(document.querySelector("svg"), 0, 0, 24, 24);
    const path = document.querySelector("path");
    place(path, 0, 0, 6, 6);
    expect(path === null ? null : controls.clickTargetOf(path).id).toBe("icon");
  });

  test("an HTML element with no control around it stays the target", () => {
    expect(clicked('<div id="x"><span id="y">a</span></div>', "#y").id).toBe("y");
  });
});

/** The element `html` writes, alone in the page. */
function alone(html: string): Element {
  document.body.innerHTML = html;
  const found = document.body.firstElementChild;
  if (found === null) {
    throw new Error("Nothing parsed");
  }
  return found;
}

describe("the fields the recorder tells apart", () => {
  test("a text area and an input that takes text are typed in, a box, a list or a button are not", () => {
    const typed = ["<textarea></textarea>", '<input type="email">', "<input>"];
    const untyped = [
      '<input type="checkbox">',
      '<input type="submit">',
      "<select></select>",
      "<div></div>",
    ];
    expect(typed.map((html) => controls.isTyped(alone(html)))).toEqual([true, true, true]);
    expect(untyped.map((html) => controls.isTyped(alone(html)))).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  test("a list, a text area and an input with a value make their own step, a button does not", () => {
    const fields = [
      "<select></select>",
      "<textarea></textarea>",
      '<input type="checkbox">',
      "<input>",
    ];
    const others = ['<input type="button">', "<button></button>", "<div></div>"];
    expect(fields.map((html) => controls.isField(alone(html)))).toEqual([true, true, true, true]);
    expect(others.map((html) => controls.isField(alone(html)))).toEqual([false, false, false]);
  });

  test("reads a field's value, and an editor's text", () => {
    const field = alone('<input value="Dupont">');
    expect(controls.typedValueOf(field)).toBe("Dupont");
    const area = alone("<textarea>Rue du Lac</textarea>");
    expect(controls.typedValueOf(area)).toBe("Rue du Lac");
  });
});
