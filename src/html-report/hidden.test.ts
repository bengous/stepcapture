import { describe, expect, test } from "bun:test";

import { STEPS } from "./fixture.ts";
import { areasFor, hide, unhide, withoutHidden } from "./hidden.ts";
import { isUntouched, readStory, removeItem, storyOf } from "./story.ts";

const SIZE = { width: 1280, height: 800 };
const BAND = { kind: "hide", x: 0, y: 0, w: 1280, h: 40 } as const;
const CORNER = { kind: "hide", x: 1000, y: 700, w: 280, h: 100 } as const;

describe("areas hidden", () => {
  const story = hide(hide(storyOf(STEPS), 2, SIZE, BAND), 5, SIZE, CORNER);

  test("belong to the image: every step that shows it shows them, and no other", () => {
    expect(areasFor(story, [2, 3])).toEqual({ ...SIZE, items: [{ ...BAND, at: 0 }], on: 2 });
    expect(areasFor(story, [5])?.items).toEqual([{ ...CORNER, at: 1 }]);
    expect(areasFor(story, [4])).toBeUndefined();
  });

  test("stay when the step they were drawn on is set aside", () => {
    expect(areasFor(removeItem(story, 2), [2, 3])?.items).toEqual([{ ...BAND, at: 0 }]);
  });

  test("change the story, are read back with it, and go one by one", () => {
    expect(isUntouched(story, STEPS.length)).toBe(false);
    expect(readStory(JSON.parse(JSON.stringify(story)), STEPS.length)).toEqual(story);
    expect(areasFor(unhide(story, 0), [2, 3])).toBeUndefined();
    expect(unhide(unhide(story, 0), 0)).toEqual(storyOf(STEPS));
  });

  test("are not in the story saved, whose images hold them painted over", () => {
    expect(withoutHidden(story)).toEqual(storyOf(STEPS));
  });
});
