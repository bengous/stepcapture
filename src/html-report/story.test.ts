import { describe, expect, test } from "bun:test";

import { STEPS } from "./fixture.ts";
import {
  addSection,
  editStep,
  isUntouched,
  marksOf,
  moveItem,
  nextPartId,
  readStory,
  removeItem,
  renameSection,
  restoreStep,
  retitle,
  shownSteps,
  splitByPage,
  storyOf,
  summarize,
} from "./story.ts";
import type { Story } from "./story.ts";

const fresh = (): Story => storyOf(STEPS);
const order = (story: Story): string =>
  story.items
    .map((item) => (item.type === "step" ? String(item.ref) : `[${item.title}]`))
    .join(" ");

const MARKS = {
  width: 1280,
  height: 800,
  items: [
    { kind: "box", x: 10, y: 10, w: 100, h: 40 },
    { kind: "label", x: 20, y: 80, text: "Prix" },
  ],
} as const;

describe("a story nobody changed", () => {
  test("shows every step in the order recorded, and is the recording as it was", () => {
    const story = fresh();
    expect(order(story)).toBe("0 1 2 3 4 5 6");
    expect(isUntouched(story, STEPS.length)).toBe(true);
  });

  test("is no longer the recording once anything is changed, even put back in place", () => {
    const story = fresh();
    expect(isUntouched(retitle(story, "Other"), STEPS.length)).toBe(false);
    expect(isUntouched(summarize(story, "Why"), STEPS.length)).toBe(false);
    expect(isUntouched(moveItem(story, 0, 2), STEPS.length)).toBe(false);
    expect(isUntouched(editStep(story, 1, { phase: "when" }), STEPS.length)).toBe(false);
    expect(isUntouched(editStep(story, 1, { marks: MARKS }), STEPS.length)).toBe(false);
    expect(isUntouched(addSection(story, 0, "a", "Part"), STEPS.length)).toBe(false);
    expect(isUntouched(moveItem(moveItem(story, 0, 2), 1, 0), STEPS.length)).toBe(true);
  });
});

describe("moving, setting aside, putting back", () => {
  test("moves an item before another, to the end, and ignores a move onto itself", () => {
    const story = fresh();
    expect(order(moveItem(story, 5, 0))).toBe("5 0 1 2 3 4 6");
    expect(order(moveItem(story, 0, 7))).toBe("1 2 3 4 5 6 0");
    expect(order(moveItem(story, 0, 2))).toBe("1 0 2 3 4 5 6");
    expect(moveItem(story, 3, 3)).toBe(story);
    expect(moveItem(story, 3, 4)).toBe(story);
    expect(moveItem(story, 9, 0)).toBe(story);
    expect(moveItem(story, 0, 8)).toBe(story);
  });

  test("sets a step aside, and puts it back after the step recorded last before it", () => {
    const moved = moveItem(fresh(), 6, 0);
    const removed = removeItem(removeItem(moved, 3), 4);
    expect(order(removed)).toBe("6 0 1 3 5");
    expect(removed.removed).toEqual([2, 4]);
    const back = restoreStep(removed, 4);
    expect(order(back)).toBe("6 0 1 3 4 5");
    expect(back.removed).toEqual([2]);
    expect(restoreStep(back, 4)).toBe(back);
    expect(order(restoreStep(removeItem(fresh(), 0), 0))).toBe("0 1 2 3 4 5 6");
  });

  test("gives a step back as the person left it: its title, comment, phase and marks", () => {
    const shaped = editStep(fresh(), 3, {
      title: "Se connecter",
      comment: "Vu",
      phase: "when",
      marks: MARKS,
    });
    const aside = removeItem(shaped, 3);
    expect(aside.aside).toEqual([
      { type: "step", ref: 3, title: "Se connecter", comment: "Vu", phase: "when", marks: MARKS },
    ]);
    expect(readStory(JSON.parse(JSON.stringify(aside)), STEPS.length)).toEqual(aside);
    const back = restoreStep(aside, 3);
    expect(back).toEqual(shaped);
    expect(removeItem(fresh(), 3).aside).toBeUndefined();
  });

  test("names a new part one past the largest number taken", () => {
    expect(nextPartId(fresh())).toBe("part-1");
    const two = addSection(addSection(fresh(), 4, "part-3", "Shop"), 0, "intro", "Intro");
    expect(nextPartId(two)).toBe("part-4");
    expect(nextPartId(removeItem(two, 5))).toBe("part-1");
  });

  test("drops a part's title without setting anything aside", () => {
    const story = addSection(fresh(), 4, "shop", "Shop");
    expect(order(story)).toBe("0 1 2 3 [Shop] 4 5 6");
    const dropped = removeItem(story, 4);
    expect(order(dropped)).toBe("0 1 2 3 4 5 6");
    expect(dropped.removed).toEqual([]);
  });

  test("leaves the story it was given as it was", () => {
    const story = fresh();
    const before = JSON.stringify(story);
    moveItem(story, 5, 0);
    removeItem(story, 1);
    addSection(story, 0, "a", "A");
    editStep(story, 1, { title: "x", comment: "y", phase: "then" });
    expect(JSON.stringify(story)).toBe(before);
  });
});

describe("what the person writes", () => {
  test("titles, comments and phases a step, and takes them away with an empty text or null", () => {
    const edited = editStep(fresh(), 5, {
      title: "  Add the backpack ",
      comment: "Why",
      phase: "then",
    });
    expect(edited.items[5]).toEqual({
      type: "step",
      ref: 5,
      title: "  Add the backpack ",
      comment: "Why",
      phase: "then",
    });
    const cleared = editStep(edited, 5, { title: " ", phase: null });
    expect(cleared.items[5]).toEqual({ type: "step", ref: 5, comment: "Why" });
  });

  test("renames a part, keeping its title when the new one is empty", () => {
    const story = addSection(fresh(), 0, "a", "Sign in");
    expect(order(renameSection(story, "a", "Log in"))).toBe("[Log in] 0 1 2 3 4 5 6");
    expect(renameSection(story, "a", "  ")).toBe(story);
  });

  test("goes back to the recorded name when the scenario's name is emptied", () => {
    expect(retitle(fresh(), "Checkout").title).toBe("Checkout");
    expect(retitle(retitle(fresh(), "Checkout"), "").title).toBeNull();
  });

  test("puts one title per page visited, dropping the titles there were", () => {
    const story = splitByPage(addSection(fresh(), 2, "old", "Old"), STEPS, (step) => step.title);
    expect(order(story)).toBe("[Sign in] 0 1 2 3 [Products] 4 5 6");
  });
});

describe("marks", () => {
  test("are a step's, and go with an empty set", () => {
    const marked = editStep(fresh(), 3, { marks: MARKS });
    expect(marksOf(marked, 3)).toEqual(MARKS);
    expect(marksOf(marked, 2)).toBeUndefined();
    expect(marksOf(editStep(marked, 3, { marks: undefined }), 3)).toBeUndefined();
  });
});

describe("readStory", () => {
  test("reads back what the page wrote", () => {
    const story = removeItem(
      editStep(addSection(moveItem(fresh(), 5, 0), 0, "a", "Cart"), 5, {
        phase: "given",
        marks: MARKS,
      }),
      4,
    );
    expect(readStory(JSON.parse(JSON.stringify(story)), STEPS.length)).toEqual(story);
  });

  test("keeps no step twice, none out of the recording, and shows at the end a step it lost", () => {
    const read = readStory(
      {
        title: 7,
        summary: "  ",
        items: [
          { type: "step", ref: 2, phase: "later", title: "x".repeat(400) },
          { type: "step", ref: 2 },
          { type: "step", ref: 99 },
          { type: "section", id: "a", title: "A" },
          { type: "section", id: "a", title: "A again" },
          { type: "section", title: "no id" },
          "nonsense",
          null,
        ],
        removed: [0, 0, 2, -1, 1.5],
      },
      STEPS.length,
    );
    expect(order(read)).toBe("2 [A] 1 3 4 5 6");
    expect(read.removed).toEqual([0]);
    expect(read.title).toBeNull();
    expect(read.summary).toBe("");
    expect(shownSteps(read)[0]).toEqual({ type: "step", ref: 2, title: "x".repeat(300) });
  });

  test("gives the recording's own story for what is not a story", () => {
    expect(readStory("nonsense", 3)).toEqual(storyOf([1, 2, 3]));
    expect(readStory(null, 2)).toEqual(storyOf([1, 2]));
  });
});
