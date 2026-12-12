import { describe, expect, test } from "bun:test";

import { PressHold } from "./held-press.ts";

const WAIT_MS = 40;
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

describe("a redraw under the tester's press", () => {
  test("is drawn at once when nothing is pressed", () => {
    const drawn: string[] = [];
    new PressHold(WAIT_MS).draw(() => drawn.push("a"));
    expect(drawn).toEqual(["a"]);
  });

  test("waits for the release, then draws the last one asked, after the click", async () => {
    const drawn: string[] = [];
    const hold = new PressHold(WAIT_MS);
    hold.press();
    hold.draw(() => drawn.push("a"));
    hold.draw(() => drawn.push("b"));
    expect(drawn).toEqual([]);
    hold.release();
    expect(drawn).toEqual([]);
    await sleep(0);
    expect(drawn).toEqual(["b"]);
    await sleep(WAIT_MS * 2);
    expect(drawn).toEqual(["b"]);
  });

  test("is drawn when the release never comes, counted from the first redraw held", async () => {
    const drawn: string[] = [];
    const hold = new PressHold(WAIT_MS);
    hold.press();
    hold.draw(() => drawn.push("a"));
    await sleep(WAIT_MS * 0.6);
    hold.draw(() => drawn.push("b"));
    await sleep(WAIT_MS * 0.6 + 5);
    expect(drawn).toEqual(["b"]);
    hold.draw(() => drawn.push("c"));
    expect(drawn).toEqual(["b", "c"]);
  });

  test("a press with nothing to redraw arms no wait", async () => {
    const drawn: string[] = [];
    const hold = new PressHold(WAIT_MS);
    hold.press();
    await sleep(WAIT_MS * 2);
    hold.draw(() => drawn.push("a"));
    expect(drawn).toEqual([]);
    hold.release();
    await sleep(0);
    expect(drawn).toEqual(["a"]);
  });
});
