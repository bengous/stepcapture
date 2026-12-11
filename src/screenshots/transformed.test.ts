import { afterAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

import { transformed, turnsBy, turnsStyle } from "./transformed.ts";

const window = new Window();
// happy-dom assigns no slot: an element is slotted only where a test says so, as Chromium would compute it.
Object.defineProperty(window.Element.prototype, "assignedSlot", {
  value: null,
  configurable: true,
});
afterAll(() => window.happyDOM.close());

function style(properties: Record<string, string>): Parameters<typeof turnsStyle>[0] {
  return {
    transform: properties["transform"] ?? "none",
    getPropertyValue: (name: string) => properties[name] ?? "",
  };
}

describe("turnsBy", () => {
  test("no transform, or one that only moves, keeps the frame as laid out", () => {
    expect(turnsBy("none")).toBe(false);
    expect(turnsBy("matrix(1, 0, 0, 1, 12, 4)")).toBe(false);
    expect(turnsBy("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 0, 1)")).toBe(false);
    // A full turn, as Chromium computes it.
    expect(turnsBy("matrix(1, -2.44929e-16, 2.44929e-16, 1, 0, 0)")).toBe(false);
  });

  test("a mirror, a half turn, a scale, a skew or a perspective does more", () => {
    expect(turnsBy("matrix(-1, 0, 0, 1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(-1, 1.22465e-16, -1.22465e-16, -1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(1, 0, 0, -1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(0.8, 0, 0, 0.8, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(1, 0, 0.5, 1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)")).toBe(true);
    expect(turnsBy("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -0.002, 0, 0, 0, 1)")).toBe(true);
  });

  test("a value it cannot read counts as one that turns", () => {
    expect(turnsBy("rotate(180deg)")).toBe(true);
    expect(turnsBy("matrix(1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(1, 0, 0, NaN, 0, 0)")).toBe(true);
  });
});

describe("turnsStyle", () => {
  test("the rotate and scale properties, which transform does not show, and a motion path turn", () => {
    expect(turnsStyle(style({}))).toBe(false);
    expect(turnsStyle(style({ rotate: "none", scale: "none", "offset-path": "none" }))).toBe(false);
    expect(turnsStyle(style({ rotate: "180deg" }))).toBe(true);
    expect(turnsStyle(style({ rotate: "x 180deg" }))).toBe(true);
    expect(turnsStyle(style({ rotate: "10deg" }))).toBe(true);
    expect(turnsStyle(style({ rotate: "0.5turn" }))).toBe(true);
    expect(turnsStyle(style({ scale: "-1 1" }))).toBe(true);
    expect(turnsStyle(style({ scale: "1 1 -1" }))).toBe(true);
    expect(turnsStyle(style({ "offset-path": 'path("M 0 0 L 100 100")' }))).toBe(true);
    expect(turnsStyle(style({ transform: "matrix(-1, 0, 0, 1, 0, 0)" }))).toBe(true);
  });

  test("a turn of nothing or a scale of one keeps the frame as laid out", () => {
    expect(turnsStyle(style({ rotate: "0deg" }))).toBe(false);
    expect(turnsStyle(style({ rotate: "0 0 1 0deg" }))).toBe(false);
    expect(turnsStyle(style({ scale: "1" }))).toBe(false);
    expect(turnsStyle(style({ scale: "1 1 1" }))).toBe(false);
  });
});

// The size a frame is laid out at in `transformed`'s tests.
const LAID_OUT = { width: 300, height: 150 };

describe("transformed", () => {
  // happy-dom lays nothing out: the frame is given its drawn box and its laid-out size, each element its style.
  const turning = new Set<Element>();
  const view = {
    getComputedStyle: (element: Element) => style(turning.has(element) ? { rotate: "180deg" } : {}),
  } as unknown as globalThis.Window;

  function frameIn(html: string, drawn = LAID_OUT): Element {
    turning.clear();
    window.document.body.innerHTML = html;
    const frame = window.document.querySelector("iframe") as unknown as Element | null;
    if (frame === null) {
      throw new Error("No frame");
    }
    frame.getBoundingClientRect = () => ({ left: 0, top: 0, ...drawn }) as DOMRect;
    Object.defineProperties(frame, {
      offsetWidth: { value: LAID_OUT.width },
      offsetHeight: { value: LAID_OUT.height },
    });
    return frame;
  }

  function turn(selector: string): void {
    const element = window.document.querySelector(selector) as unknown as Element | null;
    if (element !== null) {
      turning.add(element);
    }
  }

  test("a frame drawn at its laid-out size, within nothing that turns, is drawn as laid out", () => {
    expect(transformed(frameIn(`<div><iframe></iframe></div>`), view)).toBe(false);
    // Half a pixel off is rounding, not a scale.
    expect(transformed(frameIn(`<iframe></iframe>`, { width: 300.5, height: 149.5 }), view)).toBe(
      false,
    );
  });

  test("a frame drawn larger or smaller than laid out is scaled", () => {
    expect(transformed(frameIn(`<iframe></iframe>`, { width: 450, height: 150 }), view)).toBe(true);
    expect(transformed(frameIn(`<iframe></iframe>`, { width: 300, height: 75 }), view)).toBe(true);
  });

  test("a frame turned, or within an element that turns, at its own size, is not drawn as laid out", () => {
    const frame = frameIn(`<section id="outer"><div><iframe></iframe></div></section>`);
    turn("#outer");
    expect(transformed(frame, view)).toBe(true);
    const alone = frameIn(`<iframe></iframe>`);
    turning.add(alone);
    expect(transformed(alone, view)).toBe(true);
  });

  test("the elements a frame is drawn within are its slot's, and its shadow root's host", () => {
    const slotted = frameIn(`<div id="host"><iframe></iframe></div>`);
    const box = window.document.createElement("p");
    const slot = window.document.createElement("slot");
    box.append(slot);
    window.document.querySelector("#host")?.attachShadow({ mode: "open" }).append(box);
    Object.defineProperty(slotted, "assignedSlot", { value: slot });
    turning.add(box as unknown as Element);
    expect(transformed(slotted, view)).toBe(true);

    const inShadow = frameIn(`<div id="turned"><div id="host"></div></div><iframe></iframe>`);
    turn("#turned");
    const iframe = window.document.querySelector("iframe");
    if (iframe !== null) {
      window.document.querySelector("#host")?.attachShadow({ mode: "open" }).append(iframe);
    }
    expect(transformed(inShadow, view)).toBe(true);
  });
});
