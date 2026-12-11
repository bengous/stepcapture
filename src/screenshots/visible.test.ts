import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

import type { Rect } from "../messages.ts";

const window = new Window();

let visible: typeof import("./visible.ts");

beforeAll(async () => {
  // visible.ts tests instances against the page's DOM classes, which happy-dom exposes only on its window.
  Object.assign(globalThis, { Element: window.Element });
  visible = await import("./visible.ts");
});
afterAll(() => window.happyDOM.close());

// happy-dom lays nothing out: each element is given the box and the style the measure reads, as a page would compute.
type Style = Pick<
  CSSStyleDeclaration,
  "display" | "overflowX" | "overflowY" | "paddingLeft" | "paddingTop" | "position" | "transform"
>;
const BLOCK: Style = {
  display: "block",
  overflowX: "visible",
  overflowY: "visible",
  paddingLeft: "0px",
  paddingTop: "0px",
  position: "static",
  transform: "none",
};
const styles = new Map<Element, Style>();
const view = {
  getComputedStyle: (element: Element) => styles.get(element) ?? BLOCK,
} as unknown as globalThis.Window;

function laid(selector: string, box: Rect, style: Partial<Style> = {}): Element {
  const element = window.document.querySelector(selector) as unknown as Element | null;
  if (element === null) {
    throw new Error(`No ${selector}`);
  }
  element.getBoundingClientRect = () => ({ ...box }) as DOMRect;
  styles.set(element, { ...BLOCK, ...style });
  return element;
}

function page(html: string): void {
  styles.clear();
  window.document.body.innerHTML = html;
}

const field = { left: 50, top: 50, width: 200, height: 100 };

describe("intersect", () => {
  test("keeps what two boxes share", () => {
    expect(
      visible.intersect(
        { left: 0, top: 0, width: 100, height: 100 },
        { left: 60, top: 70, width: 100, height: 100 },
      ),
    ).toEqual({ left: 60, top: 70, width: 40, height: 30 });
  });

  test("finds nothing when the boxes only meet, or overlap along one axis only", () => {
    const box = { left: 0, top: 0, width: 100, height: 100 };
    expect(visible.intersect(box, { left: 100, top: 0, width: 50, height: 50 })).toBeNull();
    expect(visible.intersect(box, { left: 0, top: 100, width: 50, height: 50 })).toBeNull();
    expect(visible.intersect(box, { left: 20, top: 300, width: 50, height: 50 })).toBeNull();
    expect(visible.intersect(box, { left: 300, top: 20, width: 50, height: 50 })).toBeNull();
  });
});

describe("parentOf", () => {
  test("climbs from an element in a shadow root to its host, and stops above the root", () => {
    page(`<div id="host"></div>`);
    const host = window.document.querySelector("#host");
    const inner = window.document.createElement("p");
    host?.attachShadow({ mode: "open" }).append(inner);
    expect(visible.parentOf(inner as unknown as Element)).toBe(host as unknown as Element);
    const root = window.document.documentElement as unknown as Element;
    expect(visible.parentOf(root)).toBeNull();
  });
});

describe("contentInset", () => {
  test("adds the border to the padding, on each axis", () => {
    page(`<iframe id="frame"></iframe>`);
    const frame = laid("#frame", field, { paddingLeft: "7px", paddingTop: "3.5px" });
    Object.defineProperties(frame, { clientLeft: { value: 2 }, clientTop: { value: 4 } });
    expect(visible.contentInset(frame, view)).toEqual({ x: 9, y: 7.5 });
  });
});

describe("visiblePart", () => {
  test("is cut by an ancestor that clips its overflow, on the axes it clips", () => {
    page(`<div id="box"><div id="row"><span id="in">x</span></div></div>`);
    laid("#box", { left: 100, top: 0, width: 100, height: 120 }, { overflowX: "hidden" });
    const row = laid("#row", { left: 0, top: 0, width: 500, height: 500 });
    expect(visible.visiblePart(field, row, null, view)).toEqual({
      left: 100,
      top: 50,
      width: 100,
      height: 100,
    });
    laid("#box", { left: 100, top: 0, width: 100, height: 120 }, { overflowY: "auto" });
    expect(visible.visiblePart(field, row, null, view)).toEqual({
      left: 50,
      top: 50,
      width: 200,
      height: 70,
    });
  });

  test("is not cut by an inline box, an element without a box, or the root and the body", () => {
    page(`<span id="inline"><b id="none"><i id="in">x</i></b></span>`);
    const tight = { left: 0, top: 0, width: 10, height: 10 };
    for (const [selector, display] of [
      ["#inline", "inline"],
      ["#none", "contents"],
    ] as const) {
      laid(selector, tight, { display, overflowX: "hidden", overflowY: "hidden" });
    }
    laid("body", tight, { overflowX: "hidden", overflowY: "hidden" });
    laid("html", tight, { overflowX: "hidden", overflowY: "hidden" });
    const inner = laid("#in", tight);
    expect(visible.visiblePart(field, inner, null, view)).toEqual(field);
  });

  test("an absolutely placed part escapes the boxes up to the first positioned one", () => {
    page(`<div id="positioned"><div id="static"><b id="in">x</b></div></div>`);
    const tight = { left: 0, top: 0, width: 100, height: 100 };
    laid(
      "#positioned",
      { ...tight, width: 120 },
      {
        overflowX: "hidden",
        overflowY: "hidden",
        position: "relative",
      },
    );
    laid("#static", tight, { overflowX: "hidden", overflowY: "hidden" });
    const inner = laid("#in", tight);
    expect(visible.visiblePart(field, inner, "absolute", view)).toEqual({
      left: 50,
      top: 50,
      width: 70,
      height: 50,
    });
    // Not escaping, the static box clips too.
    expect(visible.visiblePart(field, inner, null, view)).toEqual({
      left: 50,
      top: 50,
      width: 50,
      height: 50,
    });
  });

  test("a fixed part escapes every box but a transformed one, and its ancestors' after it", () => {
    page(
      `<div id="outer"><div id="turned"><div id="positioned"><b id="in">x</b></div></div></div>`,
    );
    const tight = { left: 0, top: 0, width: 100, height: 100 };
    laid("#outer", { ...tight, height: 60 }, { overflowY: "hidden" });
    laid(
      "#turned",
      { ...tight, width: 80 },
      { overflowX: "hidden", transform: "matrix(1, 0, 0, 1, 0, 0)" },
    );
    laid("#positioned", tight, { overflowX: "hidden", overflowY: "hidden", position: "absolute" });
    const inner = laid("#in", tight);
    // The transformed box holds it and clips it; being static, the box around it clips it in turn.
    expect(visible.visiblePart(field, inner, "fixed", view)).toEqual({
      left: 50,
      top: 50,
      width: 30,
      height: 10,
    });
  });

  test("measured before a box scrolled, the part and the boxes inside it stand where they were", () => {
    page(`<div id="list"><div id="card"><b id="in">x</b></div></div>`);
    const list = laid("#list", { left: 0, top: 0, width: 300, height: 200 }, { overflowY: "auto" });
    laid("#card", { left: 0, top: -40, width: 300, height: 120 }, { overflowY: "hidden" });
    const inner = laid("#in", { left: 0, top: -40, width: 300, height: 120 });
    // The list scrolled its content 40 up since the frame painted: the part, and the card that clips it, stood 40
    // lower then; the list's own box did not move.
    const shifts = new Map([[list, { x: 0, y: 40 }]]);
    expect(
      visible.atPastScroll(shifts, () => visible.visiblePart(field, inner, null, view)),
    ).toEqual({
      left: 50,
      top: 90,
      width: 200,
      height: 30,
    });
    expect(visible.atPastScroll(shifts, () => visible.atPastScrollOf(inner))).toEqual({
      left: 0,
      top: 0,
      width: 300,
      height: 120,
    });
    // Once the work is done, parts are measured where they are.
    expect(visible.atPastScrollOf(inner)).toEqual({ left: 0, top: -40, width: 300, height: 120 });
    expect(visible.visiblePart(field, inner, null, view)).toEqual({
      left: 50,
      top: 50,
      width: 200,
      height: 30,
    });
  });
});

describe("unclippedPart", () => {
  test("lets a fixed element out of the boxes of its ancestors", () => {
    page(`<div id="box"><b id="badge">x</b></div>`);
    laid(
      "#box",
      { left: 0, top: 0, width: 100, height: 100 },
      { overflowX: "hidden", overflowY: "hidden" },
    );
    const badge = laid("#badge", field, { position: "fixed" });
    expect(visible.unclippedPart(badge, view)).toEqual(field);
    styles.set(badge, BLOCK);
    expect(visible.unclippedPart(badge, view)).toEqual({
      left: 50,
      top: 50,
      width: 50,
      height: 50,
    });
  });
});
