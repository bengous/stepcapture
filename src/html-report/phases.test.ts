import { describe, expect, test } from "bun:test";

import { act, navigate, STEPS } from "./fixture.ts";
import { choosePhase, guessPhases, isArrival, phasesOf } from "./phases.ts";
import { addSection, editStep, isUntouched, moveItem, removeItem, storyOf } from "./story.ts";
import type { Story } from "./story.ts";

const fresh = (): Story => storyOf(STEPS);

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
