import { afterEach, describe, expect, test } from "bun:test";

import { afterPaint, pageEventTypes } from "./page-events.ts";

const realFrame = globalThis.requestAnimationFrame;
afterEach(() => {
  globalThis.requestAnimationFrame = realFrame;
});

describe("afterPaint", () => {
  test("resolves only once two frames have passed: the one that draws, the one after it is shown", async () => {
    const frames: FrameRequestCallback[] = [];
    globalThis.requestAnimationFrame = (callback) => frames.push(callback);
    let painted = false;
    const waiting = afterPaint().then(() => {
      painted = true;
    });
    const nextFrame = async (): Promise<void> => {
      frames.shift()?.(0);
      await Promise.resolve();
    };
    await nextFrame();
    expect(painted).toBe(false);
    await nextFrame();
    await waiting;
    expect(painted).toBe(true);
  });
});

describe("pageEventTypes", () => {
  test("takes every `on…` handler, inherited ones too, and the types that have none", () => {
    const base = { onkeydown: null, onclick: null, other: 1 };
    const derived: object = Object.create(base, { oninput: { value: null, enumerable: true } });
    const types = pageEventTypes([derived, { ondrop: null }]);
    expect(types).toEqual(
      expect.arrayContaining(["keydown", "click", "input", "drop", "textInput"]),
    );
    expect(types).not.toContain("her");
  });
});
