// How long the recorder keeps the nodes a page adds, to tell a step's element redrawn as a new node from one already
// there (`standIn` in `highlight-page.ts`): `WATCH_MS` after the last step at most, and no batch older than that. The
// headless flow holds what is found inside that time (`e2e/transition-frames.e2e.ts`); a capture never asks that late
// there, so its bounds are held here, on happy-dom, on Bun's fake clock.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";

import { Window } from "happy-dom";

const window = new Window({ width: 1280, height: 800 });
const { document } = window;
const BOX = { left: 100, top: 100, width: 120, height: 40 };

let page: typeof import("./highlight-page.ts");

beforeAll(async () => {
  Object.assign(globalThis, {
    window,
    document,
    MutationObserver: window.MutationObserver,
    HTMLInputElement: window.HTMLInputElement,
    ShadowRoot: window.ShadowRoot,
    Document: window.Document,
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
  });
  page = await import("./highlight-page.ts");
});
afterAll(() => window.happyDOM.close());

// happy-dom lays nothing out: the button drawn last stands at `BOX`, and is the element found there.
let drawn: Element | null = null;

/** A new button, drawn at `BOX` in place of the last one. */
function button(): Element {
  const element = document.createElement("button") as unknown as Element;
  element.getBoundingClientRect = () => ({ ...BOX, right: 220, bottom: 140 }) as DOMRect;
  element.checkVisibility = () => true;
  drawn = element;
  return element;
}

/** Redraws the button as a new node, as a framework does, and lets the page note it. */
async function redraw(): Promise<void> {
  const old = drawn;
  old?.replaceWith(button());
  await Promise.resolve();
}

beforeEach(() => {
  jest.useFakeTimers();
  document.body.innerHTML = "";
  document.body.append(button() as never);
  document.elementFromPoint = () => drawn as never;
});
// The page's timer of the last step would hold the fake clock past the test.
afterEach(() => {
  jest.advanceTimersByTime(10_000);
  jest.useRealTimers();
});

describe("a step's element redrawn as a new node", () => {
  test("is found until `WATCH_MS` after the last step, and not once the page is no longer watched", async () => {
    const mark = page.markStep(drawn as Element, { x: 150, y: 120 });
    jest.advanceTimersByTime(4000);
    await redraw();
    jest.advanceTimersByTime(500);
    expect(page.whereIs(mark).seen).toBe("visible");
    jest.advanceTimersByTime(600);
    expect(page.whereIs(mark).seen).toBe("gone");
  });

  test("is not found once the batch that drew it is older than `WATCH_MS`, while a later step keeps the page watched", async () => {
    const mark = page.markStep(drawn as Element, { x: 150, y: 120 });
    await redraw();
    jest.advanceTimersByTime(3000);
    const other = document.createElement("p") as unknown as Element;
    document.body.append(other as never);
    page.markStep(other, null);
    jest.advanceTimersByTime(1900);
    expect(page.whereIs(mark).seen).toBe("visible");
    jest.advanceTimersByTime(200);
    expect(page.whereIs(mark).seen).toBe("gone");
  });
});
