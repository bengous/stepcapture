import { describe, expect, test } from "bun:test";

import { STEPS } from "../fixture.ts";
import { moveItem, retitle, storyOf } from "../story.ts";
import { history, UNDO_DEPTH } from "./history.ts";

describe("history", () => {
  test("undoes and redoes changes by name, and a new change drops what could be redone", () => {
    const opened = storyOf(STEPS);
    const changes = history(opened);
    expect(changes.apply("move", moveItem(opened, 0, 2))).toBe(true);
    const moved = changes.story;
    changes.apply("rename", retitle(moved, "Checkout"));
    expect(changes.undoable).toBe("rename");
    expect(changes.undo()).toBe("rename");
    expect(changes.story).toBe(moved);
    expect(changes.redoable).toBe("rename");
    expect(changes.redo()).toBe("rename");
    expect(changes.story.title).toBe("Checkout");
    changes.undo();
    changes.apply("rename", retitle(moved, "Pay"));
    expect(changes.redoable).toBeNull();
    expect(changes.redo()).toBeNull();
    expect(changes.undo()).toBe("rename");
    expect(changes.undo()).toBe("move");
    expect(changes.undo()).toBeNull();
    expect(changes.story).toBe(opened);
  });

  test("takes no change that says what the story says already", () => {
    const opened = storyOf(STEPS);
    const changes = history(opened);
    expect(changes.apply("rename", retitle(opened, ""))).toBe(false);
    expect(changes.undoable).toBeNull();
  });

  test("has changes to save until the story saved is the one shown, undone back to it too", () => {
    const opened = storyOf(STEPS);
    const changes = history(opened);
    expect(changes.dirty).toBe(false);
    changes.apply("rename", retitle(opened, "A"));
    expect(changes.dirty).toBe(true);
    changes.saved(changes.story);
    expect(changes.dirty).toBe(false);
    changes.apply("rename", retitle(changes.story, "B"));
    expect(changes.dirty).toBe(true);
    changes.undo();
    expect(changes.dirty).toBe(false);
  });

  test(`goes back ${String(UNDO_DEPTH)} changes at most`, () => {
    const changes = history(storyOf(STEPS));
    for (let at = 0; at <= UNDO_DEPTH; at += 1) {
      changes.apply(`rename ${String(at)}`, retitle(changes.story, String(at)));
    }
    let undone = 0;
    while (changes.undo() !== null) {
      undone += 1;
    }
    expect(undone).toBe(UNDO_DEPTH);
    expect(changes.story.title).toBe("0");
  });
});
