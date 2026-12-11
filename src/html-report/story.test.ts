import { describe, expect, test } from "bun:test";

import { act, navigate, STEPS } from "./fixture.ts";
import {
  addSection,
  choosePhase,
  editStep,
  guessPhases,
  isArrival,
  isUntouched,
  moveItem,
  nextPartId,
  phasesOf,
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

describe("phases", () => {
  test("guesses a sign-in page as the setting, the actions after it, and an expected result", () => {
    const phases = guessPhases(fresh(), STEPS);
    expect([...phases.values()]).toEqual([
      "given",
      "given",
      "given",
      "given",
      "when",
      "when",
      "then",
    ]);
  });

  test("guesses only the first page's opening when no password is typed there", () => {
    const steps = [
      navigate("https://shop.test/"),
      act("click", "https://shop.test/", "Menu"),
      act("click", "https://shop.test/a", "Buy"),
    ];
    expect([...guessPhases(storyOf(steps), steps).values()]).toEqual(["given", "when", "when"]);
  });

  test("guesses from the order shown, and keeps a phase the person chose", () => {
    const story = editStep(moveItem(fresh(), 6, 0), 5, { phase: "then" });
    expect(guessPhases(story, STEPS).get(6)).toBe("then");
    expect(guessPhases(story, STEPS).get(0)).toBe("when");
    expect(phasesOf(story, STEPS).get(5)).toBe("then");
    expect(guessPhases(story, STEPS).get(5)).toBe("when");
  });

  test("keeps a phase chosen only where it differs from the guess, so that the step follows the guess", () => {
    const chosen = choosePhase(fresh(), STEPS, 4, "then");
    expect(phasesOf(chosen, STEPS).get(4)).toBe("then");
    const guessedAgain = choosePhase(chosen, STEPS, 4, "when");
    expect(isUntouched(guessedAgain, STEPS.length)).toBe(true);
    const followed = moveItem(choosePhase(fresh(), STEPS, 4, "when"), 4, 0);
    expect(phasesOf(followed, STEPS).get(4)).toBe("given");
    const kept = moveItem(choosePhase(fresh(), STEPS, 4, "then"), 4, 0);
    expect(phasesOf(kept, STEPS).get(4)).toBe("then");
    expect(isUntouched(choosePhase(fresh(), STEPS, 0, "given"), STEPS.length)).toBe(true);
  });
});

describe("arrivals", () => {
  test("is a page opened right after a click, across a part's title, and not once the person titled it", () => {
    const story = addSection(fresh(), 4, "shop", "Shop");
    expect(isArrival(fresh(), STEPS, 4)).toBe(true);
    expect(isArrival(story, STEPS, 5)).toBe(true);
    expect(isArrival(fresh(), STEPS, 0)).toBe(false);
    expect(isArrival(fresh(), STEPS, 5)).toBe(false);
    expect(isArrival(editStep(fresh(), 4, { title: "The shop" }), STEPS, 4)).toBe(false);
    expect(isArrival(removeItem(fresh(), 3), STEPS, 3)).toBe(false);
  });
});

describe("readStory", () => {
  test("reads back what the page wrote", () => {
    const story = removeItem(
      editStep(addSection(moveItem(fresh(), 5, 0), 0, "a", "Cart"), 5, { phase: "given" }),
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
