import { describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

import { heldList } from "./held-list.ts";

const window = new Window();
const page = window.document as unknown as Document;
Object.assign(globalThis, { document: page, HTMLButtonElement: window.HTMLButtonElement });

const pointer = (target: EventTarget, type: string, button: number): void => {
  target.dispatchEvent(
    new window.PointerEvent(type, { bubbles: true, button }) as unknown as Event,
  );
};

describe("a list of buttons pressed", () => {
  test("is held by the main button until the pointer is released, not by another", async () => {
    const list = page.createElement("ol");
    const button = page.createElement("button");
    list.append(button);
    page.body.append(list);
    const hold = heldList(list);
    const drawn: string[] = [];

    pointer(button, "pointerdown", 2);
    hold.draw(() => drawn.push("right"));
    expect(drawn).toEqual(["right"]);

    pointer(button, "pointerdown", 0);
    hold.draw(() => drawn.push("main"));
    expect(drawn).toEqual(["right"]);
    pointer(page, "pointerup", 0);
    expect(drawn).toEqual(["right"]);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(drawn).toEqual(["right", "main"]);
  });
});
